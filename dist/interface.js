'use strict';
// Store normalized centers, independent of render scale and browser chrome.
// Unmoved controls keep their responsive CSS positions.
function setupInterface(){
 const key='rapture.interface.v1',bar=byId('layoutBar'),hint=byId('layoutHint');
 const controls=['movePad','hudPlasmid','hudWeapon','hudCrouch','hudUse','hudAttack',
   'hudReload','hudAmmo','hudHeal','pause'].map(byId);
 const profiles=['portrait','landscape','borderless'];
 let saved=read(),draft=null,drag=null,wide=false;
 function read(){
   const layouts={portrait:{},landscape:{},borderless:{}};
   try{
     const data=JSON.parse(localStorage.getItem(key));
     for(const name of profiles)for(const {id} of controls){
       const point=data?.[name]?.[id];
       if(Array.isArray(point)&&point.length===2&&point.every(v=>Number.isFinite(v)&&v>=0&&v<=1))
         layouts[name][id]=point;
     }
   }catch{}
   return layouts;
 }
 const portrait=()=>window.innerHeight>window.innerWidth;
 const profile=()=>(draft?wide:borderless)?'borderless':portrait()?'portrait':'landscape';
 const turned=()=>draft?wide&&portrait():rotated;
 function bounds(){
   const r=surface.getBoundingClientRect();
   return {w:turned()?r.height:r.width,h:turned()?r.width:r.height,x:r.x,y:r.y};
 }
 function center(el,box){
   const r=el.getBoundingClientRect(),x=r.x+r.width/2-box.x,y=r.y+r.height/2-box.y;
   return turned()?{x:y,y:box.h-x,rx:r.height/2,ry:r.width/2}:{x,y,rx:r.width/2,ry:r.height/2};
 }
 function place(el,box,origin,x,y){
   const fit=(v,r,size)=>Math.max(r+6,Math.min(size-r-6,v));
   x=fit(x,origin.rx,box.w);y=fit(y,origin.ry,box.h);
   el.style.translate=(x-origin.x)+'px '+(y-origin.y)+'px';
   return [x/box.w,y/box.h];
 }
 function release(){
   if(drag)drag.el.classList.toggle('dragging',false);
   drag=null;
 }
 function apply(){
   release();
   if(draft){
     body.classList.toggle('rotated',turned());
     body.classList.toggle('borderless',wide);
     byId('layoutMode').textContent=profile();
     byId('layoutSwitch').setAttribute('aria-pressed',String(wide));
     const label=wide?'Preview framed layout':'Preview borderless';
     byId('layoutSwitch').setAttribute('aria-label',label);
     byId('layoutSwitch').title=label;
   }
   for(const el of controls)el.style.translate='';
   if(!draft&&(mode!=='play'||desktopMode))return;
   const layout=(draft||saved)[profile()];
   const moved=controls.filter(el=>layout[el.id]);
   if(!moved.length)return;
   const box=bounds(),origins=moved.map(el=>center(el,box));
   moved.forEach((el,i)=>{
     const [x,y]=layout[el.id];
     place(el,box,origins[i],x*box.w,y*box.h);
   });
 }
 function edit(){
   if(draft)return;
   draft=JSON.parse(JSON.stringify(saved));wide=borderless;
   guide.close();syncPause();
   body.classList.toggle('desktop',false);
   body.classList.toggle('active',true);
   body.classList.toggle('customizing',true);
   bar.hidden=false;bar.classList.toggle('below',false);
   hint.textContent='Drag buttons and stick';
   apply();
 }
 function finish(save){
   if(!draft)return;
   if(save){
     try{localStorage.setItem(key,JSON.stringify(draft))}
     catch{hint.textContent='Cannot save on this device';return}
     saved=draft;
   }
   draft=null;bar.hidden=true;
   body.classList.toggle('customizing',false);
   body.classList.toggle('desktop',desktopMode);
   body.classList.toggle('active',mode==='play');
   body.classList.toggle('borderless',borderless);
   body.classList.toggle('rotated',rotated);
   apply();guide.showModal();syncPause();
 }
 function pointer(e){
   if(!draft||bar.contains(e.target))return;
   e.stopImmediatePropagation();e.preventDefault();
   if(e.type==='pointerdown'){
     if(drag||e.button!==0)return;
     const el=controls.find(item=>item===e.target||item.contains(e.target));
     if(!el)return;
     const box=bounds(),start=center(el,box);
     el.style.translate='';
     const origin=center(el,box);
     place(el,box,origin,start.x,start.y);
     drag={el,box,origin,start,id:e.pointerId,x:e.clientX,y:e.clientY};
     el.setPointerCapture(e.pointerId);
     el.classList.toggle('dragging',true);
   }else if(drag&&e.pointerId===drag.id){
     if(e.type==='pointermove'){
       const {el,box,origin,start}=drag;
       const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
       const x=start.x+(turned()?dy:dx),y=start.y+(turned()?-dx:dy);
       draft[profile()][el.id]=place(el,box,origin,x,y);
     }else release();
   }
 }
 for(const type of ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture'])
   surface.addEventListener(type,pointer,true);
 byId('customize').onclick=edit;
 byId('layoutReset').onclick=()=>{draft[profile()]={};apply()};
 byId('layoutSwitch').onclick=()=>{wide=!wide;apply()};
 byId('layoutDock').onclick=()=>bar.classList.toggle('below');
 byId('layoutSave').onclick=()=>finish(true);
 byId('layoutCancel').onclick=()=>finish(false);
 document.fonts?.ready.then(apply);
 return {get active(){return !!draft},apply,cancel:()=>finish(false)};
}
