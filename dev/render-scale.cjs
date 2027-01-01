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

// Exercise the borderless HUD compositor with distinct scene and overlay pixels.
const runner=fs.readFileSync(__dirname+'/../dist/runner.js','utf8');
const wideFrame=vm.runInNewContext('('+runner.slice(runner.indexOf('function wideFrame('))+')',{SCENE});
for(const scale of [1,2,3]){
 SCENE.scale=scale;
 for(const width of [427,488,536]){
   const src={data:new Uint16Array(76800*scale*scale).fill(0xf800)};
   src.mask=new Uint8Array(src.data.length).fill(1);
   const native=new Uint16Array(76800),hud=new Uint32Array(76800);
   function put(x,y,color){
     native[y*320+x]=color;
     hud[y*320+x]=color+1;
   }
   const at=(x,y)=>(y*width*scale+x)*scale;
   const center=(width-320)>>1,left=width-320-15;
   for(const x of [161,229,230,319])for(const y of [15,59,60,62])put(x,y,0x1234);
   const goal=wideFrame(src,hud,width,null,native,false,true);
   for(const x of [161,229,230,319])for(const y of [15,59,60,62]){
     assert.equal(goal.data[at(x+center,y)],0x1234);
     assert.equal(goal.mask[at(x+center,y)],0);
   }
   hud.fill(0);native.fill(0);
   put(244,194,0xeed5);put(244,195,0xeed5);
   put(250,200,0x4321); // Portrait overlaps the caption during entry.
   put(302,190,0x1234);
   put(68,200,0xffff);put(100,200,0x2222);put(287,232,0xffff);
   const diary=wideFrame(src,hud,width,null,native,true,false);
   assert.equal(diary.data[at(left+250,59)],0x4321);
   assert.equal(diary.data[at(left+302,49)],0x1234);
   assert.equal(diary.data[at(left+68,59)],0xffff);
   assert.equal(diary.data[at(left+100,59)],(0xf800&0xe79c)>>>2);
   assert.equal(diary.data[at(left+287,91)],0xffff);
   assert.equal(diary.data[at(center+68,168)],0xf800);
 }
}
console.log('Borderless goal banners and audio diaries passed at 1x, 2x and 3x.');
