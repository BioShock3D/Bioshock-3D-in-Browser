// Run both optimized affine entries with a synthetic projected triangle.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {SCENE,installSpans,texturePlane,preciseView,rememberMesh,projectTriangle,useProjection}=vm.runInNewContext(fs.readFileSync(__dirname+'/../dist/spans.js','utf8')+'\n;({SCENE,installSpans,texturePlane,preciseView,rememberMesh,projectTriangle,useProjection})');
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

// Keep low matrix bits, preserve fractional vertices and reject clipped input.
{
 const W=new Int32Array(2048),H=new Uint16Array(W.buffer),r=new Int32Array(18);
 const dst=300,src=320,s=400;
 for(let i=0;i<16;i+=5)W[dst+i]=W[src+i]=65536;
 W[src+2]=-9;
 r[0]=4*dst;r[1]=4*src;
 preciseView(r,W);
 assert.equal(W[dst+2],-9);
 // Three vertices with z = -128, projected with focal length 320.
 W.set([16384,0,-8388608, 65536,0,-8388608, 0,65536,-8388608],600);
 r[13]=s*4;r[1]=600*4;r[2]=3;r[3]=700*4;r[4]=320*65536;r[11]=3;
 W[s]=3;W[s+1]=dst*4;
 rememberMesh(r,W);
 W[s+136]=r[3];W[s+138]=800*4;W[s+128]=3;
 W[s+139]=120;W[s+140]=160;
 H.set([0,1,2],1600);
 for(let i=0;i<3;i++){
   for(let k=0;k<3;k++)W[700+12*i+k]=W[s+88+i*8+k]=W[s+126-i-3*k]=Math.floor(SCENE.mesh.xyz[3*i+k]);
 }
 projectTriangle(r,W,H);
 assert(Math.abs(SCENE.projected[0].x-160.625)<0.001);
 useProjection(r,W);
 assert.equal(W[s+126],161);
 assert.equal(W[s+120],512);
 assert.equal(r[10],160);
 projectTriangle(r,W,H);
 assert.equal(SCENE.projected,null);
}
console.log('View precision, fractional projection and clipped fallback passed.');

// Screen clipping turns one triangle into a fan. Its rounded edge UVs
// must not change the original texture plane, even with perspective off.
{
 const W=new Int32Array(1024),p=100,s=p+140;
 W[p-1]=0x306a4;W[p+133]=4*(p+143);
 SCENE.geometry=true;SCENE.projectionFrame=s;
 SCENE.projected=[{x:-4,y:0,q:3},{x:4,y:0,q:1},{x:4,y:8,q:1}];
 for(let i=0;i<3;i++){
   const {x,y,q}=SCENE.projected[i],a=p+143+12*i;
   W[s+126-i]=x;W[s+123-i]=y;W[s+120-i]=q;
   W[s+117-i*2]=x+4;W[s+116-i*2]=y;
   W[a]=Math.max(x,0);W[a+1]=y;
   W[a+2]=W[p+87+i]=i===0?2:1;
   W[a+5]=W[p+78+i]=i===0?3:8;
   W[a+6]=W[p+81+i]=y;
 }
 function atEdge(native){
   const plane=texturePlane(W,p,native);
   const evalX=g=>g[0]-plane.x*g[1];
   return evalX(plane.u)/evalX(plane.q);
 }
 SCENE.perspective=false;
 assert.equal(atEdge(false),4);
 assert.equal(atEdge(true),2);
 SCENE.perspective=true;
 assert.equal(atEdge(false),2);
 SCENE.projectionFrame++;
 assert.equal(atEdge(false),3);
 assert.equal(texturePlane(W,p,true),null);
}
console.log('Clipped UVs, perspective modes and stale-frame fallback passed.');

// The original triangle crosses the eye plane. The clipper can emit two
// pieces with different integer UVs, but both must sample the same surface.
{
 const W=new Int32Array(2048),H=new Uint16Array(W.buffer),r=new Int32Array(18);
 const parent=100,s=parent+140;
 W[parent-1]=0x306a4;W[parent+133]=4*(parent+143);
 r[13]=4*s;r[4]=100*65536;r[11]=3;
 W[s+140]=160;W[s+139]=120;W[s+128]=3;W[s+138]=3200;
 H.set([0,1,2],1600);
 for(let i=0;i<3;i++){
   const a=parent+143+i*12;
   W[a+2]=W[parent+87+i]=300;
   W[parent+78+i]=-1; // native perspective path has no affine UV copies
 }
 SCENE.geometry=true;SCENE.perspective=false;
 for(const z of [-10,0,10]){
   const xyz=[-10,-10,100,10,-10,100,0,20,z];
   SCENE.mesh={n:3,out:2800,xyz};W[s+136]=2800;
   for(let i=0;i<3;i++){
     const v=xyz.slice(3*i,3*i+3);
     W.set(v,700+12*i);
     W.set([...v,10+v[0],10+v[1]],s+88+8*i);
   }
   projectTriangle(r,W,H);
   assert.equal(SCENE.projected,null);
   const plane=texturePlane(W,parent,true);
   assert(plane);
   assert(Math.abs(plane.u[0]/plane.q[0]-10)<1e-8);
   assert(Math.abs(plane.v[0]/plane.q[0]-10)<1e-8);
   assert.equal(texturePlane(W,parent,false),null);
   W[700]++;
   projectTriangle(r,W,H);
   assert.equal(texturePlane(W,parent,true),null);
 }
}
console.log('Near-plane texture mapping and native scratch isolation passed.');
