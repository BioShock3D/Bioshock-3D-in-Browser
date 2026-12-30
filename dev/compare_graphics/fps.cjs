// Deterministic gameplay comparison. Emit raw RGB565 to stdout and a motion trace to stderr.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),z=require('node:zlib');
const [shot,quality]=process.argv.slice(2);
if(!["0","7"].includes(shot)||!["original","smooth","60"].includes(quality))throw Error("Expected 0 or 7 and original, smooth or 60");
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
global.postMessage=({type,data})=>{
 if(type==='frame')frame=data;
 if(type==='error')throw Error(data);
};
global.importScripts=(...files)=>files.forEach(f=>vm.runInThisContext(fs.readFileSync(path.join(folder,f),'utf8'),{filename:f}));
global.importScripts('runner.js');
function msg(type,data){global.onmessage({data:{type,data}})}
function tick(n,ms){for(let i=0;i<n;i++){t+=ms;callback()}}
global.onmessage({data:{type:'init',files:assets,enhanced:hd,preferences:{geometry:true,perspective:true,framerate:quality==="60"?60:quality==="smooth"?30:0}}});
const env=vm.runInThisContext('()=>({game,view:playerView(),entering,journey})');
const level=Number(shot);
if(level===0)msg('load','arrival');else msg('level',level);
for(let i=0;i<480&&env().entering;i++)tick(1,58);
tick(16,33);
// Walk through the Fort Frolic entrance before starting its pan.
if(level===7){msg('move',[0,-1]);tick(46,33);msg('move',[0,0]);tick(8,33)}
const {game:g,view:v}=env(),f=(v.cam+172)>>2;
const factor=quality==='60'?2:1;
const n=(process.env.CHECK_FPS?60:180)*factor;
let old,changes=0;
const trace=[];
for(let i=0;i<n;i++){
 if(i===8*factor)msg('move',[0,-1]);
 if(i===29*factor)msg('move',[0,0]);
 const yaw=i<45*factor?-.64:i<135*factor?.64:-.64;
 msg('look',[yaw/factor,(i<90*factor?-.08:.08)/factor]);
 tick(1,Math.round((i+1)*1000/(30*factor))-Math.round(i*1000/(30*factor)));
 // Use the guest buffer before browser HUD overlays and skip captions.
 const raw=g.screen().slice(320*50,320*150);
 if(old&&raw.some((x,j)=>x!==old[j]))changes++;
 old=raw;
 trace.push(Array.from(g.W.slice(f,f+12)));
 if(!process.env.CHECK_FPS)process.stdout.write(Buffer.from(frame.buffer,frame.byteOffset,frame.byteLength));
}
process.stderr.write(JSON.stringify({changes,trace}));
