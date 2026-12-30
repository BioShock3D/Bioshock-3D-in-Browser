'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {execFileSync:exec}=require('node:child_process');
const dist=path.resolve(__dirname,'../../dist');
const read=name=>fs.readFileSync(path.join(dist,name),'utf8');
const ui=read('controls.js');
const bytes=require('node:zlib').gunzipSync(fs.readFileSync(path.join(dist,'game.bin')));
const files={};
for(let p=0;p<bytes.length;){
 const length=bytes[p],size=bytes.readUInt32LE(p+1);p+=5;
 const key=bytes.toString('utf8',p,p+length);p+=length;
 files[key]=bytes.subarray(p,p+size);p+=size;
}
const gearCatalog=vm.runInNewContext(ui.slice(ui.indexOf('function readGearCatalog'),ui.indexOf('let gearCatalog='))+
 'readGearCatalog(files)',{files,TextDecoder});
// Use the actual selector's markup and sprites to composite the paused frames
// without a browser or real-time screen recorder.
function renderWheel(pixels,state,index,tmp){
 gearCatalog.forEach(({icon},id)=>fs.writeFileSync(path.join(tmp,id+'.bmp'),icon));
 const labels={},dial={};
 vm.runInNewContext(ui.slice(ui.indexOf('function paintGear'),ui.indexOf('function aimGear'))+'paintGear()',
   {gearCatalog,gear:{...state,index},gearDial:dial,byId:id=>labels[id]={}});
 const args=['-size','320x240','-depth','8','rgb:-','-sample','960x720!',
   '-fill','#03080d80','-draw','rectangle 0,0 960,720'];
 const medals=[...dial.innerHTML.matchAll(/class="medal([^"]*)" style="left:([^%]+)%;top:([^%]+)%;--icon:var\(--gear(\d+)/g)]
   .map(([,classes,x,y,id])=>({x:Math.round(480+(x-50)*5.184),y:Math.round(382+(y-50)*5.184),id,
     r:classes.includes('hub')?83:67,lit:classes.includes('selected')}));
 for(const {x,y} of medals){
   for(const [width,color] of [[26,'#261a11'],[20,'#9a8047'],[14,'#164038']])
     args.push('-stroke',color,'-strokewidth',width,'-draw','line 480,382 '+x+','+y);
 }
 args.push('-stroke','none');
 for(const {x,y,r,id,lit} of medals){
   const circle=(radius,color)=>args.push('-fill',color,'-draw',joinCircle(x,y,radius));
   if(lit)for(let i=20;i>0;i-=2)circle(r+i,'#ffbb1010');
   circle(r+4,lit?'#fff0a6':'#251b11');
   circle(r,lit?'#ffcf54':'#a78b58');
   circle(r-4,lit?'#ffed93':'#453321');
   const d=2*(r-8);
   args.push('(',path.join(tmp,id+'.bmp'),'-sample',d+'x'+d+'!', '-alpha','set','-brightness-contrast',lit?'4x0':'-14x0',
     '(','-size',d+'x'+d,'xc:black','-fill','white','-draw',joinCircle(d/2,d/2,d/2),')',
     '-alpha','off','-compose','CopyOpacity','-composite',')','-geometry','+'+(x-d/2)+'+'+(y-d/2),'-compose','Over','-composite');
 }
 for(const [name,font,size,y] of [['gearName','jost',48,22],['gearHelp','bebas',32,650]]){
   args.push('-gravity','North','-font',path.join(dist,font+'.ttf'),'-pointsize',size,
     '-fill','black','-annotate','+2+'+(y+3),labels[name].textContent,
     '-fill','#fff5d3','-annotate','+0+'+y,labels[name].textContent);
 }
 return exec('convert',[...args.map(String),'-depth','8','rgb:-'],{input:pixels,maxBuffer:4000000});
}
function joinCircle(x,y,r){return 'circle '+x+','+y+' '+(x+r)+','+y}
module.exports=renderWheel;
