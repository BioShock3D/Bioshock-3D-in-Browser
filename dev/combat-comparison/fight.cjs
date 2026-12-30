'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),z=require('node:zlib');
const tag=process.argv[2];
if(!['old','rate','new'].includes(tag))throw Error('Choose old, rate or new');
const hd=true,folder=path.resolve(__dirname,'../../dist'),assets={};
for(const k of ['game','part2','sound']){
 const b=z.gunzipSync(fs.readFileSync(path.join(folder,k+'.bin')));
 for(let p=0;p<b.length;){
   const n=b[p],s=b.readUInt32LE(p+1);p+=5;
   const key=b.toString('utf8',p,p+n);p+=n;
   assets[key]=new Uint8Array(b.subarray(p,p+s));p+=s;
 }
}
console.log=console.debug=()=>{};
let t=0,callback,frame,seed=123;
Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
global.self=global;
global.performance={now:()=>t};
global.setTimeout=fn=>{callback=fn;return 1};
global.clearTimeout=()=>{callback=null};
const cues=[],clips=JSON.parse(Buffer.from(assets['audio.json']));
global.postMessage=({type,data})=>{
 if(type==='frame')frame=data;
 if(type==='sound')cues.push([t,...data]);
 if(type==='error')throw Error(data);
};
global.importScripts=(...files)=>files.forEach(f=>vm.runInThisContext(fs.readFileSync(path.join(folder,f),'utf8'),{filename:f}));
global.importScripts('runner.js');
function msg(type,data){global.onmessage({data:{type,data}})}
function tick(n,ms){for(let i=0;i<n;i++){t+=ms;callback()}}
global.onmessage({data:{type:'init',files:assets,enhanced:hd,preferences:{renderScale:Number(process.env.RENDER_SCALE||1),bilinear:process.env.BILINEAR==="1",geometry:tag!=="old",perspective:tag!=="old",framerate:tag==="new"?60:0}}});
const env=vm.runInThisContext('()=>({game,view:playerView(),entering,journey})');
msg('combat',{index:2,hd});
for(let j=0;j<480&&env().entering;j++)tick(1,58);
if(env().entering)throw Error('Scene load timeout');
const out=fs.openSync(tag+'.raw','w'),W=game.W;
function actor(id,name){let a=W.indexOf(id,0x290000>>2);while(a>=0&&game.str(a*4+8).toLowerCase()!==name)a=W.indexOf(id,a+1);return a}
const dad=actor(0x12bf8,'bigdaddybouncer_1'),sis=actor(0x121fc,'littlesister_1');
function pos(a){const k=W[a+26]>>2;return Array.from(W.slice(k,k+3),x=>Math.round(x/65536))}
function equip(id){msg('gear',null);msg('gear',id)}
msg('autoLock',false);equip(5);
const begin=t,cam=(playerView().cam+172)>>2,rad=180/Math.PI;
const fallen=actor(0x12bf8,'bigdaddybouncer_2');
if([dad,sis,fallen].includes(-1))throw Error('Missing combat actors');
// Use ordinary look inputs. Pan from the patrol to the fallen Bouncer
// and back, with a short downward tilt as the player approaches.
function steer(i){
 const glance=Math.max(0,Math.min(1,(i-136)/19,(230-i)/22));
 const root=W[dad+26]>>2,dx=W[root]-W[cam],dz=W[root+2]-W[cam+2];
 const yaw=Math.atan2(W[cam+3],W[cam+5])*rad;
 const body=W[fallen+26]>>2;
 const target=Math.atan2(dx+(W[body]-W[root])*glance,dz+(W[body+2]-W[root+2])*glance)*rad;
 const delta=(yaw-target+540)%360-180;
 const pitch=Math.asin(W[cam+4]/65536)*rad;
 if(i%45===0)console.error('camera',i,...Array.from(W.slice(cam,cam+3),x=>Math.round(x/65536)),yaw.toFixed(2),target.toFixed(2),pitch.toFixed(2));
 const amount=Math.min(1,i/42);
 return [Math.max(-3,Math.min(3,delta*0.29*amount)),(pitch+glance*16)*.23];
}

const snapshot=tag==='new'?new Int32Array(W.length):null;
const write=()=>fs.writeSync(out,Buffer.from(frame.buffer,frame.byteOffset,frame.byteLength));
const attacks=[52,115,352,390,428,466,504,560,598];
const moves=new Map([
 // Inspect the fallen Bouncer, then back up.
 [156,[0,-.64]],[179,[0,0]],[192,[0,.64]],[215,[0,0]],
 // Circle left to line up the first shotgun blast.
 [274,[-.72,0]],[320,[0,0]],
 // Strafe out of the charge and close the gap during the reload.
 [400,[.75,.55]],[439,[0,0]],[472,[0,-1]],[498,[0,0]],
 [509,[0,1]],[537,[0,0]],
 // Rush the Bouncer for the finishing shots, then retreat.
 [545,[0,-.85]],[565,[0,0]],[578,[0,.85]],[600,[0,0]]
]);
const preview=process.env.DETAIL_SHOT==="1";
for(let i=0;i<(preview?138:648);i++){
 if(attacks.includes(i))msg('key',['demo','fire',true]);
 if(attacks.includes(i-3))msg('key',['demo','fire',false]);
 if(moves.has(i))msg('move',moves.get(i));
 if(i===84)equip(6);
 if(i===266){
   fs.writeFileSync(tag+'.json',JSON.stringify(gearState()));
   equip(3);
 }
 if(i===303)equip(15);
 const dt=Math.round((i+1)*1000/30)-Math.round(i*1000/30);
 const look=steer(i);
 // The extra render can change guest RNG and scratch state. Roll back
 // that draw before delivering the same full input to all three runs.
 if(snapshot&&extraDraw){
   const saved=seed;
   snapshot.set(W);
   msg('look',look.map(v=>v/2));
   tick(1,17);
   write();
   seed=saved;
   W.set(snapshot);
   msg('look',look);
   tick(1,dt-17);
 }else{
   write();
   msg('look',look);
   tick(1,dt);
 }
 if(mode!=='play'||autoLock||W[(playerView().player+984)>>2])throw Error('Unexpected state at '+i);
 write();
 if(i%15===0)console.error(i,mode,pos(dad).join(),pos(sis).join(),W[dad+193],gearState().weapon,gearState().plasmid);
}
fs.closeSync(out);
fs.writeFileSync(tag+'.events',JSON.stringify(cues.map(([at,id,k,v])=>[at-begin,id,k,v,clips[k]?.[3]])));
if(tag==='old'){fs.writeFileSync('clips.json',JSON.stringify(clips));fs.writeFileSync('clips.bin',assets['audio.bin']);}
