'use strict';
const fs=require('node:fs'),path=require('node:path');
const renderWheel=require('../banner/wheel-overlay.cjs');
const read=name=>fs.readFileSync(path.resolve(__dirname,'../../dist',name),'utf8');
const tmp=process.cwd();
for(const [,id,data] of read('game.css').matchAll(/--gear(\d+):url\(data:image\/png;base64,([^)]+)/g))
 fs.writeFileSync(path.join(tmp,id+'.png'),Buffer.from(data,'base64'));
for(const tag of process.argv.slice(2)){
 const state=JSON.parse(fs.readFileSync(tag+'.json'));state.slots=state.slots.filter(n=>n<5);
 const p=Buffer.alloc(153600),rgb=Buffer.alloc(230400);
 fs.readSync(fs.openSync(tag+'.raw','r'),p,0,p.length,531*p.length);
 for(let i=0;i<76800;i++){
  const x=p.readUInt16LE(2*i);
  rgb[i*3]=(x>>11)*255/31;rgb[i*3+1]=(x>>5&63)*255/63;rgb[i*3+2]=(x&31)*255/31;
 }
 for(const j of [0,3])fs.writeFileSync(tag+j+'.rgb',renderWheel(rgb,state,j,tmp));
}
