// Verify the host rasterizer independently of gameplay and post-processing.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {SCENE,beginScene,composeScene,scaledTriangle,filtered565}=vm.runInNewContext(
 fs.readFileSync(__dirname+'/../dist/spans.js','utf8')+
 '\n;({SCENE,beginScene,composeScene,scaledTriangle,filtered565})');
const W=new Int32Array(4096),H=new Uint16Array(W.buffer),B=new Uint8Array(W.buffer);
const tex=4000,pal=3000,key=0xf81f;
B.set([0,1,2,3],tex);
H.set([0xf800,0x07e0,0x001f,0xffff],pal);
const sample=(x,y)=>filtered565(H,B,tex,pal,key,1,2,x,y);
assert.equal(sample(.5,.5),0xf800);
assert.equal(sample(1,1),0x8410);
assert.equal(sample(-.5,.5),0x07e0);
H[pal+3]=key;
assert.equal(sample(1,1),key);
assert.equal(sample(.75,.75),(19<<11)|(13<<5)|6,'Exclude keyed neighbors');
H[pal+3]=0xffff;
const p=100,a=p+143;
W[p-1]=0x306a4;W[p+133]=a*4;
for(const [i,[x,y]] of [[0,0],[4,0],[0,4]].entries())
 W.set([x,y,100,0,0,x*1.5,y*1.5],a+i*12);
for(const scale of [2,3]){
 beginScene(scale,false);
 const triangle=()=>scaledTriangle(W,H,B,p,null,false,false,tex,pal,key,1,2,0,15,0);
 triangle();
 assert.equal(SCENE.color[0],0xf800);
 assert.equal(SCENE.color[scale-1],0x07e0,'Extra samples inside one native pixel');
 const native=new Uint16Array(76800).fill(17),mask=new Uint8Array(76800).fill(1);
 mask[1]=0;
 const result=composeScene(native,mask);
 assert.equal(result.data.length,76800*scale*scale);
 assert.equal(result.data.at(-1),17,'No coverage uses original data');
 for(let y=0;y<scale;y++)for(let x=scale;x<2*scale;x++){
   const i=y*320*scale+x;
   assert.equal(result.data[i],17,'Native HUD was overwritten');
   assert.equal(result.mask[i],0);
 }
 beginScene(scale,true);
 assert.equal(SCENE.depth[0],0);
 triangle();
 assert.notEqual(SCENE.color[scale-1],0x07e0);
}
console.log('Bilinear palette filtering, wrapping, color key, 2x/3x subpixels and HUD preservation passed.');
