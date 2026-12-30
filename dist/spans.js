/* The three most common scan converters in 1.5.2.1. Each entry follows
   its ARM prologue, just as the first scanline begins. Return via the
   matching epilogue with the saved guest registers intact. These routines
   are optional. Set fast=false to use individual ARM instructions. */
// Track the last 3D color at each pixel. Store RGB565 + 1 so black
// remains distinct from pixels untouched by the scan converters.
const SCENE={base:0,c:new Uint32Array(320*240)};
// Nokia 1.5.2.1 render-only hooks. The applet normally discards six
// bits from BOTH operands, even when loading a view onto identity.
function preciseView(r,W){
 const dst=r[0]>>>2,src=r[1]>>>2;
 const out=SCENE.matrix||(SCENE.matrix=new Int32Array(16));
 for(let j=0;j<16;j+=4){
   for(let i=0;i<4;i++){
     let sum=0;
     for(let k=0;k<4;k++)sum+=W[dst+i+4*k]*W[src+j+k];
     out[i+j]=Math.round(sum/65536);
   }
 }
 W.set(out,dst);
 return true;
}

// Preserve fractional model-view results alongside the native 48-byte
// transformed vertices. Leave the game's vertex and collision buffers alone.
function rememberMesh(r,W){
 const s=r[13]>>>2,m=W[s+1]>>>2,n=r[2],src=r[1]>>>2;
 SCENE.mesh=null;
 if(W[s]!==3||n<1||n>65535||src+3*n>W.length||m+16>W.length)return;
 const xyz=SCENE.xyz?.length>=3*n?SCENE.xyz:(SCENE.xyz=new Float64Array(3*n));
 for(let j=0;j<n*3;j+=3){
   const x=W[src+j]/65536,y=W[src+j+1]/65536,z=W[src+j+2]/65536;
   for(let k=0;k<3;k++){
     const p=m+k;
     const v=(W[p]*x+W[p+4]*y+W[p+8]*z+W[p+12])/8192;
     xyz[j+k]=k===0?v:-v;
   }
 }
 SCENE.mesh={xyz,n,out:r[3]};
}

// For surfaces crossing the camera, solve on the original triangle before
// near clipping. Rows are homogeneous screen positions (fX, fY, Z).
// The three cross products form the inverse up to a common determinant.
// This avoids dividing by a vertex's Z, which may be zero or negative.
function surfacePlane(W,s,mesh,indices,focal){
 const rows=[];
 for(let i=0;i<3;i++){
   const v=indices[i],p=(mesh.out>>>2)+12*v,t=s+88+i*8;
   if(v>=mesh.n||W[p]!==W[t]||W[p+1]!==W[t+1]||W[p+2]!==W[t+2])return null;
   const j=3*v;
   rows.push([mesh.xyz[j]*focal,mesh.xyz[j+1]*focal,mesh.xyz[j+2]]);
 }
 function cross([x,y,z],[a,b,c]){return [x*b-y*a,y*c-z*b,z*a-x*c]}
 const [a,b,c]=rows,A=cross(b,c),B=cross(c,a),C=cross(a,b);
 const det=a[2]*A[0]+a[0]*A[1]+a[1]*A[2];
 if(!Number.isFinite(det)||Math.abs(det)<1)return null;
 function gradient(u,v,w){
   return A.map((n,i)=>(n*u+B[i]*v+C[i]*w)/det);
 }
 return {x:W[s+140],y:W[s+139],q:gradient(1,1,1),
   u:gradient(W[s+91],W[s+99],W[s+107]),v:gradient(W[s+92],W[s+100],W[s+108])};
}

// Before the reciprocal table drops 15 bits, recover the source vertices.
// Match the actual clipped input before using any cached coordinates.
function projectTriangle(r,W,H){
 SCENE.surface=SCENE.projected=null;
 const s=r[13]>>>2,mesh=SCENE.mesh;
 if(!mesh||r[11]!==3||W[s+136]!==mesh.out)return;
 const first=(W[s+138]>>>1)+W[s+128]-3;
 const focal=r[4]/65536,points=[];
 SCENE.projectionFrame=s;
 if(W[s+90]<=20||W[s+98]<=20||W[s+106]<=20){
   SCENE.surface=surfacePlane(W,s,mesh,H.subarray(first,first+3),focal);
   return;
 }
 for(let i=0;i<3;i++){
   const v=H[first+i],p=(mesh.out>>>2)+12*v;
   if(v>=mesh.n||W[p]!==W[s+126-i]||W[p+1]!==W[s+123-i]||W[p+2]!==W[s+120-i])return;
   const j=v*3,z=mesh.xyz[j+2];
   if(!(z>20&&z<32767))return;
   const x=W[s+140]+focal*mesh.xyz[j]/z,y=W[s+139]+focal*mesh.xyz[j+1]/z;
   if(!(Math.abs(x)<8192&&Math.abs(y)<8192))return;
   points.push({x,y,q:524288/z});
 }
 SCENE.projected=points;
}

// Feed nearest-pixel endpoints to native culling, clipping and coverage.
// Keep the unrounded plane for the texture samples.
function useProjection(r,W){
 const s=r[13]>>>2,points=SCENE.projected;
 if(!points)return;
 for(let i=0;i<3;i++){
   const {x,y,q}=points[i];
   W[s+120-i]=Math.round(q);
   if(i===2){r[10]=Math.round(x);r[0]=Math.round(y)-W[s+139]}
   else{W[s+126-i]=Math.round(x);W[s+123-i]=Math.round(y)}
 }
}
// Nokia 1.5.2.1 triangle setup at the two scanline calls in bio3d.mod.
// The parent frame holds the three projected vertices (12 words each).
// q is reciprocal depth, increasing toward the eye. Interpolate u*q,
// v*q and q across the screen, then divide only at visible samples.
function texturePlane(W,parent,native=false){
 const ret=W[parent-1];
 if((ret!==0x306a4&&ret!==0x30738)||W[parent+133]!==4*(parent+143))return null;
 const a=parent+143,b=a+12,c=b+12;
 for(let i=0;i<3;i++){
   const p=a+i*12;
   if(W[p+2]<=0||W[p+2]!==W[parent+87+i]||
      (!native&&(W[p+5]!==W[parent+78+i]||W[p+6]!==W[parent+81+i])))return null;
 }
 let q=W[a+2],qb=W[b+2],qc=W[c+2];
 let x=W[a],y=W[a+1],bx=W[b]-x,by=W[b+1]-y,cx=W[c]-x,cy=W[c+1]-y;
 const pts=SCENE.geometry&&SCENE.projected;
 // The screen clipper rounds new vertices and their UVs at the viewport
 // edges. Each triangle in its fan still belongs to the original plane.
 // Verify the caller frame, all three depths and the two saved XY pairs
 // (the third pair lives in registers) before reading pre-clip UVs.
 const source=parent+140;
 // The perspective routine does not populate the affine UV scratch slots.
 if(SCENE.geometry&&(native||SCENE.perspective)&&SCENE.surface&&
    SCENE.projectionFrame===source)return SCENE.surface;
 const original=pts&&SCENE.projectionFrame===source&&pts.every((v,i)=>
   Math.round(v.q)===W[source+120-i]&&(i===2||
     (Math.round(v.x)===W[source+126-i]&&Math.round(v.y)===W[source+123-i])));
 if(original){
   const [A,B,C]=pts;
   x=A.x;y=A.y;bx=B.x-x;by=B.y-y;cx=C.x-x;cy=C.y-y;
   if(native||SCENE.perspective){q=A.q;qb=B.q;qc=C.q}
   else q=qb=qc=1;
 }else if(native||!SCENE.perspective||(q===qb&&q===qc))return null;
 const det=bx*cy-by*cx;
 if(Math.abs(det)<0.5)return null;
 function gradient(f,g,h){
   const db=g*qb-f*q,dc=h*qc-f*q;
   return [f*q,(db*cy-dc*by)/det,(dc*bx-db*cx)/det];
 }
 if(original)return {x,y,q:gradient(1,1,1),
   u:gradient(W[source+117],W[source+115],W[source+113]),
   v:gradient(W[source+116],W[source+114],W[source+112])};
 return {x,y,q:gradient(1,1,1),u:gradient(W[a+5],W[b+5],W[c+5]),
         v:gradient(W[a+6],W[b+6],W[c+6])};
}
// Palette entries are RGB565. Filter colors, never the palette indices.
// Keep the original color-key coverage and renormalize around masked taps.
function filtered565(H,B,tex,pal,alpha,mx,my,x,y){
 const row=mx+1;
 x-=.5;y-=.5;
 const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
 const left=ix&mx,right=(ix+1)&mx,top=tex+((iy*row)&my),bottom=tex+(((iy+1)*row)&my);
 const a=H[pal+B[top+left]],b=H[pal+B[top+right]],c=H[pal+B[bottom+left]],d=H[pal+B[bottom+right]];
 if(a===b&&a===c&&a===d)return a;
 if((fy<.5?(fx<.5?a:b):(fx<.5?c:d))===alpha)return alpha;
 const wa=a===alpha?0:(1-fx)*(1-fy),wb=b===alpha?0:fx*(1-fy);
 const wc=c===alpha?0:(1-fx)*fy,wd=d===alpha?0:fx*fy;
 const inv=1/(wa+wb+wc+wd);
 // The channels are nonnegative. Shift after adding half a unit to round.
 return ((((a>>11)*wa+(b>>11)*wb+(c>>11)*wc+(d>>11)*wd)*inv+.5)<<11)|
   ((((a>>5&63)*wa+(b>>5&63)*wb+(c>>5&63)*wc+(d>>5&63)*wd)*inv+.5)<<5)|
   (((a&31)*wa+(b&31)*wb+(c&31)*wc+(d&31)*wd)*inv+.5|0);
}

function beginScene(scale,filter){
 SCENE.filter=filter;
 SCENE.scale=scale;
 SCENE.lastTriangle=null;
 if(scale===1)return;
 const size=76800*scale*scale;
 if(SCENE.depth?.length!==size){
   SCENE.depth=new Float32Array(size);
   SCENE.color=new Uint16Array(size);
 }
 SCENE.depth.fill(0);
}

// Rasterize the clipped triangle once, even when the handset emits two
// trapezoids. Only the host buffer grows. Native spans still supply the
// coverage mask and fallback colors for unsupported effects.
function scaledTriangle(W,H,B,p,plane,native,blend,tex,pal,alpha,mx,my,sx,sy,target){
 const ret=W[p-1],a=p+143,b=a+12,c=b+12;
 if(target!==SCENE.base||W[p+133]!==4*a||(ret!==0x306a4&&ret!==0x30738))return;
 // The two halves can use the same stack address as the next triangle.
 // Match the vertices as well as the texture before skipping a second half.
 const last=SCENE.lastTriangle;
 SCENE.lastTriangle=null;
 if(ret===0x30738&&last&&last.tex===tex&&last.xyz.every((v,i)=>v===W[a+(i/3|0)*12+i%3]))return;
 if(ret===0x306a4)SCENE.lastTriangle={tex,xyz:[W[a],W[a+1],W[a+2],W[b],W[b+1],W[b+2],W[c],W[c+1],W[c+2]]};
 const {scale:S,color,depth,filter}=SCENE,stride=320*S;
 const ax=W[a],ay=W[a+1],bx=W[b],by=W[b+1],cx=W[c],cy=W[c+1];
 const det=(bx-ax)*(cy-ay)-(cx-ax)*(by-ay);
 if(!det)return;
 const x0=Math.max(0,Math.min(ax,bx,cx)*S),x1=Math.min(stride,Math.max(ax,bx,cx)*S);
 const y0=Math.max(0,Math.min(ay,by,cy)*S),y1=Math.min(240*S,Math.max(ay,by,cy)*S);
 const db=(cy-ay)/(det*S),dc=(ay-by)/(det*S);
 const za=W[a+2],zb=W[b+2],zc=W[c+2],correct=native||SCENE.perspective;
 const qa=correct?za:1,qb=correct?zb:1,qc=correct?zc:1;
 const ua=W[a+5]*qa,ub=W[b+5]*qb,uc=W[c+5]*qc;
 const va=W[a+6]*qa,vb=W[b+6]*qb,vc=W[c+6]*qc;
 const us=1/(2**sx),vs=65536/(2**sy*(mx+1));
 for(let y=y0;y<y1;y++){
   const py=(y+.5)/S,px=(x0+.5)/S;
   let j=y*stride+x0;
   let wb=((px-ax)*(cy-ay)-(py-ay)*(cx-ax))/det;
   let wc=((py-ay)*(bx-ax)-(px-ax)*(by-ay))/det;
   for(let x=x0;x<x1;x++,j++,wb+=db,wc+=dc){
     const wa=1-wb-wc;
     if(wa< -1e-8||wb< -1e-8||wc< -1e-8)continue;
     const z=za*wa+zb*wb+zc*wc;
     if(z<=depth[j])continue;
     let u,v,q;
     if(plane){
       const dx=(x+.5)/S-plane.x,dy=py-plane.y;
       q=plane.q[0]+dx*plane.q[1]+dy*plane.q[2];
       u=plane.u[0]+dx*plane.u[1]+dy*plane.u[2];
       v=plane.v[0]+dx*plane.v[1]+dy*plane.v[2];
     }
     if(!plane||!(q>0)){
       q=correct?z:1;
       u=ua*wa+ub*wb+uc*wc;
       v=va*wa+vb*wb+vc*wc;
     }
     const tx=u*us/q,ty=v*vs/q;
     let col=filter?filtered565(H,B,tex,pal,alpha,mx,my,tx,ty):
       H[pal+B[tex+((Math.floor(ty)*(mx+1))&my)+(Math.floor(tx)&mx)]];
     if(col===alpha)continue;
     if(blend&&depth[j])col=(color[j]&col)+(((color[j]^col)&0xf7de)>>>1);
     color[j]=col;depth[j]=z;
   }
 }
}

// Expand native HUD pixels exactly, without filtering. A zero depth means
// this sample came from a draw path we don't accelerate.
function composeScene(pixels,mask){
 const {scale:S,depth,color}=SCENE;
 const data=new Uint16Array(depth.length),coverage=new Uint8Array(depth.length);
 for(let y=0,j=0;y<240;y++)for(let dy=0;dy<S;dy++){
   for(let i=y*320,end=i+320;i<end;i++){
     const visible=mask[i],fallback=pixels[i];
     for(let dx=0;dx<S;dx++,j++){
       coverage[j]=visible;
       data[j]=visible&&depth[j]?color[j]:fallback;
     }
   }
 }
 return {data,mask:coverage};
}

function installSpans(blocks,base){
 function done(r,W,s,bytes){
   let i=s+(bytes>>2);
   for(let j=4;j<=11;j++)r[j]=W[i++];
   r[14]=W[i++];r[13]=i<<2;
   r[16]=0;r[17]=1;r[18]=0;
   return r[14];
 }
 function affine(r,W,H,B,blend){
   const s=r[13]>>>2,alpha=W[s],tex=W[s+1],pal=W[s+2]>>>1,
    mx=W[s+3],my=W[s+4],sx=Math.min(W[s+5]&255,31),sy=Math.min(W[s+6]&255,31),
    target=W[s+7]>>>1,zb=W[s+(blend?33:31)]>>>1,
    ix=blend?W[s+14]:W[s+12],iy=blend?W[s+13]:W[s+11],iz=W[s+(blend?15:13)],
    du=W[s+(blend?12:10)],dv=W[s+(blend?11:9)],dz=W[s+(blend?10:8)],
    dx=W[s+(blend?19:17)],stride=W[s+(blend?20:18)],dw=W[s+(blend?16:14)];
   let width=W[s+(blend?17:15)],idx=W[s+(blend?18:16)],x=r[blend?7:5],
    u=blend?W[s+9]:r[9],v=blend?W[s+8]:r[10],z=r[11],rows=W[s+(blend?21:19)];
   const plane=(SCENE.geometry||SCENE.perspective)&&texturePlane(W,s+(blend?31:29));
   const filtering=SCENE.filter&&SCENE.scale===1;
   const uScale=filtering?1/(65536*2**sx):0,vScale=filtering?1/((mx+1)*2**sy):0;
   if(SCENE.scale>1)scaledTriangle(W,H,B,s+(blend?31:29),plane,false,blend,tex,pal,alpha,mx,my,sx,sy,target);
   for(;rows>=0;rows--){
     let n=(width+65535)>>16,j=idx+(x>>16),a=u,b=v,c=z;
     let uq,vq,q;
     if(plane){
       const dx=(x>>16)-plane.x,dy=idx/stride-plane.y;
       uq=plane.u[0]+dx*plane.u[1]+dy*plane.u[2];
       vq=plane.v[0]+dx*plane.v[1]+dy*plane.v[2];
       q=plane.q[0]+dx*plane.q[1]+dy*plane.q[2];
     }
     for(let i=0;i<n;i++,j++,a=a+ix|0,b=b+iy|0,c=c+iz|0){
       const depth=c>>16;
       if(H[zb+j]>=depth)continue;
       let tx=a,ty=b;
       if(plane){
         const depthQ=q+i*plane.q[1];
         if(depthQ>0){
           const scale=65536/depthQ;
           tx=Math.floor((uq+i*plane.u[1])*scale);
           ty=Math.floor((vq+i*plane.v[1])*scale);
         }
       }
       const color=filtering?
         filtered565(H,B,tex,pal,alpha,mx,my,tx*uScale,ty*vScale):
         H[pal+B[tex+((ty>>sy)&my)+(((tx>>16)>>sx)&mx)]];
       if(color===alpha)continue;
       if(blend){
         const prev=H[target+j];
         H[target+j]=(prev&color)+(((prev^color)&0xf7de)>>>1);
       }else H[target+j]=color;
       SCENE.c[target+j-SCENE.base]=H[target+j]+1;
       H[zb+j]=depth;
     }
     idx+=stride;width=width+dw|0;x=x+dx|0;u=u+du|0;v=v+dv|0;z=z+dz|0;
   }
   return done(r,W,s,blend?88:80);
 }
 blocks[(base+0x96d54)>>2]=(r,W,H,B)=>affine(r,W,H,B,false);
 blocks[(base+0x96f78)>>2]=(r,W,H,B)=>affine(r,W,H,B,true);
 blocks[(base+0x97654)>>2]=function perspective(r,W,H,B){
   const s=r[13]>>>2,alpha=W[s+1],tex=W[s+2],pal=W[s+3]>>>1,mx=W[s+4],my=W[s+5],
    sx=Math.min(W[s+6]&255,31),sy=Math.min(W[s+7]&255,31),target=W[s+8]>>>1,
    dz=W[s+9],dv=W[s+10],du=W[s+11],iy=W[s+12],ix=W[s+13],iz=W[s+14],
    dw=W[s+15],dx=W[s+18],stride=W[s+19],zb=W[s+31]>>>1,
    recip=W[W[(base+0x977b0)>>2]>>>2]>>>2;
   const plane=SCENE.geometry&&texturePlane(W,s+29,true);
   const filtering=SCENE.filter&&SCENE.scale===1;
   const uScale=filtering?1/(2**sx):0,vScale=filtering?1/((mx+1)*2**sy):0;
   if(SCENE.scale>1)scaledTriangle(W,H,B,s+29,plane,true,false,tex,pal,alpha,mx,my,sx,sy,target);
   let idx=r[7],u=r[8],v=r[9],z=r[10],x=W[s+17],width=W[s+16];
   for(let rows=W[s];rows>=0;rows--){
     x=x+dx|0;idx+=stride;u=u+du|0;v=v+dv|0;z=z+dz|0;
     let n=(width+65535)>>16,j=idx+(x>>16),a=u,b=v,c=z-iz|0;
     for(let i=0;i<n;i++,j++,a=a+ix|0,b=b+iy|0,c=c+iz|0){
       const depth=c>>>16;
       if(H[zb+j]>=depth)continue;
       const f=W[recip+depth]>>8;
       let ty=Math.imul(f,b)>>7,tx=filtering?Math.imul(f,a)/8388608:Math.imul(f,a)>>23;
       if(plane){
         const px=(x>>16)+i-plane.x,py=idx/stride-plane.y;
         const q=plane.q[0]+px*plane.q[1]+py*plane.q[2];
         if(q>0){
           tx=(plane.u[0]+px*plane.u[1]+py*plane.u[2])/q;
           if(!filtering)tx=Math.floor(tx);
           ty=Math.floor(65536*(plane.v[0]+px*plane.v[1]+py*plane.v[2])/q);
         }
       }
       const color=filtering?
         filtered565(H,B,tex,pal,alpha,mx,my,tx*uScale,ty*vScale):
         H[pal+B[tex+((ty>>sy)&my)+((tx>>sx)&mx)]];
       if(color!==alpha){H[target+j]=color;H[zb+j]=depth;SCENE.c[target+j-SCENE.base]=color+1}
     }
     width=width+dw|0;
   }
   return done(r,W,s,80);
 };
 // ARM compiler's signed and unsigned integer divmod entrypoints.
 blocks[(base+0x564)>>2]=r=>{let d=r[0],n=r[1];r[0]=n/d;r[1]=n%d;return r[14]};
 blocks[(base+0x63c)>>2]=r=>{let d=r[0]>>>0,n=r[1]>>>0;r[0]=n/d;r[1]=n%d;return r[14]};
}
