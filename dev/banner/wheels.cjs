// Run with Node 22+, ImageMagick and FFmpeg. Silent capture at 20 fps.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {execFileSync:exec}=require('node:child_process');
const dist=path.resolve(__dirname,'../../dist');
const read=name=>fs.readFileSync(path.join(dist,name),'utf8');
let now=0,next,frame;
global.self=global.window=global;
global.performance={now:()=>now};
global.setTimeout=fn=>{next=fn;return 1};
global.clearTimeout=()=>next=null;
global.importScripts=(...names)=>names.forEach(name=>vm.runInThisContext(read(name),{filename:name}));
global.postMessage=({type,data})=>{
 if(type==='error')throw Error(data);
 if(type==='frame')frame=Buffer.from(data.buffer,data.byteOffset,data.byteLength);
};
global.fetch=async name=>new Response(fs.readFileSync(path.join(dist,name)));
importScripts('runner.js');
const io=read('io.js');
vm.runInThisContext(io.slice(io.indexOf('function decode64'),io.indexOf('function notify')));
const sendInput=(type,data)=>self.onmessage({data:{type,data}});
function tick(){now+=50;next()}
async function record(){
 const bundles=Object.assign(await unpack('game'),await unpack('part2'));
 self.onmessage({data:{type:'init',files:bundles}});
 sendInput('load','arrival');
 sendInput('combat',{index:2,hd:true});
 while(entering)tick();
 sendInput('autoLock',true);
 const w=game.W;
 let dad=w.indexOf(0x12bf8,0x290000>>2);
 while(dad>=0&&game.str(dad*4+8)!=='bigdaddyBouncer_1')dad=w.indexOf(0x12bf8,dad+1);
 const events=[];
 let count=0;
 function play(n){
   for(let i=0;i<n;i++){
     tick();
     if(mode!=='play')throw Error('Unexpected mode '+mode);
     fs.writeFileSync(path.join(tmp,count+'.raw'),frame);
     count++;
   }
 }
 function equip(id){
   const state=gearState();
   const action=id<5?'weapon':id<8?'plasmid':'ammo';
   const slots=id>=8?state.rounds.map(r=>r.id):state.slots.filter(s=>(s<5)===(id<5));
   if(count)events.push({at:count,slots,rounds:state.rounds,from:slots.indexOf(state[action]),to:slots.indexOf(id)});
   sendInput('gear',null);
   sendInput('gear',id);
   play(15);
   if(gearState()[action]!==id)throw Error('Equip failed: '+id);
 }
 function shoot(){
   sendInput('key',['demo','fire',true]);
   play(2);
   sendInput('key',['demo','fire',false]);
   play(17);
 }
 equip(5);
 play(10);
 shoot();
 equip(6);
 shoot();
 equip(0);
 equip(3);
 equip(15);
 play(22); // Wait for the reload animation.
 for(let i=0;i<3;i++){
   shoot();
   if(gearState().rounds[1].clip!==3-i)throw Error('Missed shotgun input');
 }
 play(4);
 console.log('Bouncer HP after combat:',w[dad+193]);
 encode(count,events);
}
// Use the actual selector's markup and sprites to composite the paused frames
// without a browser or real-time screen recorder.
function renderWheel(pixels,state,index){
 const ui=read('controls.js');
 const labels={},dial={};
 vm.runInNewContext(ui.slice(ui.indexOf('const gearNames='),ui.indexOf('let gear=null'))+
   ui.slice(ui.indexOf('function paintGear'),ui.indexOf('function aimGear'))+'paintGear()',
   {gear:{...state,index},gearDial:dial,byId:id=>labels[id]={}});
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
   args.push('(',path.join(tmp,id+'.png'),'-sample',d+'x'+d+'!', '-alpha','set','-brightness-contrast',lit?'4x0':'-14x0',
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
function encode(count,events){
 for(const [,id,data] of read('game.css').matchAll(/--gear(\d+):url\(data:image\/png;base64,([^)]+)/g))
   fs.writeFileSync(path.join(tmp,id+'.png'),Buffer.from(data,'base64'));
 const raw=path.join(tmp,'demo.rgb'),out=fs.openSync(raw,'w');
 const rgb=Buffer.alloc(320*240*3);
 for(let n=10;n<count;n++){
   const src=fs.readFileSync(path.join(tmp,n+'.raw'));
   for(let i=0;i<76800;i++){
     const v=src.readUInt16LE(2*i);
     rgb[3*i]=(v>>11)*255/31;
     rgb[3*i+1]=(v>>5&63)*255/63;
     rgb[3*i+2]=(v&31)*255/31;
   }
   const big=Buffer.alloc(960*720*3);
   for(let y=0;y<720;y++)for(let x=0;x<960;x++){
     const a=((y/3|0)*320+(x/3|0))*3,b=(y*960+x)*3;
     big[b]=rgb[a];big[b+1]=rgb[a+1];big[b+2]=rgb[a+2];
   }
   fs.writeSync(out,big);
   const e=events.find(event=>event.at===n+1);
   if(e){
     for(const [index,duration] of [[e.from,7],[e.to,19]]){
       const still=renderWheel(rgb,e,index);
       if(still.length!==big.length)throw Error('Unexpected overlay size');
       for(let j=0;j<duration;j++)fs.writeSync(out,still);
     }
   }
 }
 fs.closeSync(out);
 const ff=['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','960x720','-r','20','-i',raw];
 exec('ffmpeg',[...ff,'-c:v','libx264','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart','Bouncer-Wheels.mp4']);
 exec('ffmpeg',[...ff,'-vf','setpts=0.6*PTS,fps=15,scale=480:360:flags=lanczos','-c:v','libwebp_anim','-quality','76','-loop','0','Bouncer-Wheels.webp']);
}
const tmp=fs.mkdtempSync(path.resolve('wheel-frames-'));
record().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>fs.rmSync(tmp,{recursive:true,force:true}));
