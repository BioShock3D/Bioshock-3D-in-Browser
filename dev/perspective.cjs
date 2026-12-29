// Run both optimized affine entries with a synthetic projected triangle.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {SCENE,installSpans}=vm.runInNewContext(fs.readFileSync(__dirname+'/../dist/spans.js','utf8')+'\n;({SCENE,installSpans})');
const blocks=[];
installSpans(blocks,0x10000);
for(const blend of [false,true]){
 function sample(enabled,far=1,ret=0x306a4){
   const W=new Int32Array(4096),H=new Uint16Array(W.buffer),B=new Uint8Array(W.buffer);
   const r=new Int32Array(18),s=100,parent=s+(blend?31:29);
   W[parent-1]=ret;W[parent+133]=(parent+143)*4;
   // At (4,0) affine u=4. With q=(3,1,3), perspective u=2.
   for(const [i,[x,y,q]] of [[0,0,3],[8,0,far],[0,8,3]].entries()){
     W.set([x,y,q,0,0,x,y],parent+143+i*12);
     W[parent+78+i]=x;W[parent+81+i]=y;W[parent+87+i]=q;
   }
   r[13]=4*s;r[11]=3<<16;
   W.set([0,4000,5000,7,0,0,0,6000],s);
   W[s+(blend?14:12)]=65536;
   W[s+(blend?17:15)]=8<<16;
   W[s+(blend?20:18)]=320;
   W[parent+2]=8000;
   for(let i=0;i<8;i++){B[4000+i]=i;H[2500+i]=2*(i+1)}
   SCENE.perspective=enabled;
   blocks[(0x10000+(blend?0x96f78:0x96d54))>>2](r,W,H,B);
   assert.equal(H[4004],3);
   return H[3004];
 }
 const original=blend?5:10;
 assert.equal(sample(false),original);
 assert.equal(sample(true),blend?3:6);
 assert.equal(sample(true,1,0x30738),blend?3:6);
 assert.equal(sample(true,3),original);
 assert.equal(sample(true,0),original);
 assert.equal(sample(true,1,0),original);
}
console.log('Perspective sampling, blending, depth and fallback passed.');
