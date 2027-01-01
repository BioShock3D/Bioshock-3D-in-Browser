/* The guest keeps its 320 x 240 framebuffer. Only the host presentation
   and coverage mask can grow. No guest network or native file I/O. */
'use strict';
if(typeof machine==='undefined')importScripts('abi.js','spans.js','arm.js','brew.js','levels.js','story.js');
let game,files,mode='',stopped=true,interval,last=0,exiting=false,saved,paused=false,boost=false;
let baseFiles,campaign=null,devMap=null,entering=null;
const keys=new Map(),send=(type,data)=>postMessage({type,data});
const code={up:0x31,down:0x32,left:0x33,right:0x34,ok:0x35,back:0x30,lsk:0x36,rsk:0x37,ammo:0x33,
 fire:0x26,use:0x21,strafeL:0x28,strafeR:0x2a,weapon:0x24,plasmid:0x22,star:0x2b,pound:0x2c};
const motion={up:0x23,down:0x29,left:0x25,right:0x27};
// Touch controls for the Nokia 7705 build. The game owns the active
// player, camera and collision tests. Resolve the pointers on each tick
// because loading a saved game can move all three objects.
const stickAxes=[0,0],lookDelta=[0,0],turnAxes=[0,0];
const tileTaps=[],menuSteps=[];
let manualView=0,walkRate=1,lookRate=1;
let autoRescue=true,autoLock=false;
let viewport=320;
let renderScale=1,bilinear=false;
function setPreferences(values){
 renderScale=[2,3].includes(values?.renderScale)?values.renderScale:1;
 bilinear=values?.bilinear===true;
 const rate=(value,low,high)=>Number.isFinite(value)?Math.max(low,Math.min(high,value))/100:1;
 walkRate=rate(values?.walk,50,200);
 lookRate=rate(values?.look,25,250);
 const selected=values?.framerate??(values?.smoothView===true?30:0);
 viewRate=selected===60||selected===30?selected:0;
 extraDraw=false;offsetMS=0;
 eyePose=null;deadline=null;poses.clear();previousPoses.clear();
 SCENE.geometry=values?.geometry===true;
 SCENE.surface=SCENE.projected=SCENE.mesh=null;
 SCENE.perspective=values?.perspective===true;
 autoRescue=values?.autoRescue!==false;
 if(!autoRescue)lostSince=null;
}
// The applet's 0x645a4 gate limits the entire simulation to 13 Hz.
// Both campaigns already draw every worker tick. Capture the eye (including
// crouch and head bob) while the game builds its view on a simulation tick.
const SIM_MS=1000/13,FRAME_MS=1000/30;
let viewRate=0,eyePose=null,extraDraw=false,viewUpdated=false,offsetMS=0;
let deadline=null,poses=new Map(),previousPoses=new Map();
// A3D builds animated actors in world coordinates. Sample each vertex
// buffer once per simulation step, keyed by its guest address. Only keep
// meshes visible in consecutive steps, with matching topology and no jumps.
function blendPose(r,W,t){
 const src=r[1]>>>2,n=r[2]*3;
 // Type 4 is a world actor. Type 7 includes the first-person weapon
 // and the separate 1,680-vertex hand. Both use packed XYZ triples.
 const type=W[r[13]>>>2];
 if(n<12||n>6144||src+n>W.length||(type!==4&&type!==7))return;
 let pose=poses.get(src);
 if(!pose){
   const prior=previousPoses.get(src),old=prior?.type===type?prior:null;
   const to=old?.from?.length===n?old.from:new Int32Array(n);
   to.set(W.subarray(src,src+n));
   const from=old?.to?.length===n?old.to:null;
   let moving=false;
   if(from)for(let i=0;i<n;i++){
     const delta=Math.abs(to[i]-from[i]);
     if(delta>32*65536){moving=false;break}
     if(delta)moving=true;
   }
   poses.set(src,pose={src,type,from,to,moving});
 }
 if(pose.type!==type||!pose.moving||pose.to.length!==n||t>=1)return;
 const {from,to}=pose;
 // A shared buffer may have been repopulated by a different draw.
 for(let i=0;i<n;i++)if(W[src+i]!==to[i])return;
 for(let i=0;i<n;i++)W[src+i]=Math.round(from[i]+(to[i]-from[i])*t);
 return pose;
}
// The A3D object draw saves the node on its stack and passes world
// translation in r6-r8 before composing the model matrix. Blend those
// working registers only. The door bounds and lock state stay native.
function blendTranslation(r,W,t){
 const sp=r[13]>>>2,node=W[sp+1];
 if(W[sp+5]!==0xa24e8||!node)return;
 // Negative keys separate node transforms from vertex buffer addresses.
 const key=-node;
 let pose=poses.get(key);
 if(!pose){
   const to=r.slice(6,9),from=previousPoses.get(key)?.to;
   poses.set(key,pose={to,from:from&&nearby(from,to,32)?from:null});
 }
 const {from,to}=pose;
 if(!from||t>=1||r[6]!==to[0]||r[7]!==to[1]||r[8]!==to[2])return;
 for(let i=0;i<3;i++)r[6+i]=Math.round(from[i]+(to[i]-from[i])*t);
}
function recordEye(cam){
 viewUpdated=true;
 if(!viewRate||mode!=='play')return;
 const at=(cam+172)>>2,to=game.W.slice(at,at+3),time=game.now;
 const continuous=eyePose?.cam===cam&&time>eyePose.time&&
   time-eyePose.time<=2*SIM_MS&&nearby(to,eyePose.to,18);
 const recycled=previousPoses;
 previousPoses=poses;poses=recycled;poses.clear();
 if(!continuous)previousPoses.clear();
 eyePose={cam,from:continuous?eyePose.to:to,to,time};
}
function renderView(){
 if(!viewRate||!eyePose||mode!=='play')return;
 const v=playerView();
 if(v?.cam!==eyePose.cam||!canWalk(v)||classify()!=='play')return;
 const {time,from,to}=eyePose,age=game.now-time+offsetMS;
 if(age<0||age>2*SIM_MS)return;
 // Blend translation only, never extrapolating past a collision. The
 // current look basis is used immediately, including between simulation ticks.
 viewUpdated=true;
 const t=Math.min(1,(age+FRAME_MS)/SIM_MS);
 return {cam:v.cam,blend:Math.min(1,age/SIM_MS),eye:from.map((x,i)=>Math.round(x+(to[i]-x)*t))};
}
function resetAxes(){
 extraDraw=false;offsetMS=0;
 eyePose=null;deadline=null;poses.clear();previousPoses.clear();
 stickAxes.fill(0);lookDelta.fill(0);turnAxes.fill(0);
 tileTaps.length=0;menuSteps.length=0;
}
// Mirror the applet's task 100 dispatch at 0xc7730, 0xc77f8 and
// 0xc7ef8. Scene+500 requests the first Medical Pavilion lesson and can
// stay set throughout later hacks. The liquid's row and the puzzle ID
// vary across machines and must never be used as menu indicators.
function hackBoard(){
 const {W}=game,manager=W[0x225900>>2];
 if(!manager||W[(manager+0x138)>>2]!==100)return 0;
 const scene=W[(manager+0xd8)>>2];
 return scene&&W[(scene+0x1f0)>>2];
}
function hackMode(board){
 if(!board)return 'hackWait';
 const {W,B}=game;
 if(W[(board+0x2774)>>2])return 'hack'; // instruction page
 if(W[(board+0x2770)>>2])return 'offer';
 if(B[board+0x2778])return 'hack'; // success or failure
 return 'pipes';
}
function chooseHack(choice){
 if(mode!=='offer'||paused||stopped||!Number.isInteger(choice)||choice<0||choice>3)return;
 const board=hackBoard();
 if(hackMode(board)!=='offer')return;
 if(choice>=2){
   // Let the applet check cash, tools and availability. Highlight the
   // requested secondary action via Down, leaving confirmation to OK.
   game.B[board+0x1318]=choice-2;
   input('option','down',true);input('option','down',false);return;
 }
 game.B[board+0x1318]=choice;
 input('offer','ok',true);input('offer','ok',false);
}
function pipeBoard(){
 const board=hackBoard(),{H}=game;
 if(hackMode(board)!=='pipes')return 0;
 return H[(board+0x12ac)>>1]<6&&H[(board+0x12ae)>>1]<6?board:0;
}
function queueTile(cell){
 if(mode!=='pipes'||paused||stopped||!Array.isArray(cell)||cell.length!==2||
    !cell.every(n=>Number.isInteger(n)&&n>=0&&n<6)||tileTaps.length>=12)return;
 // A direct touch takes over from a held direction immediately.
 for(const [id,key] of keys)if(motion[key.action])release(id);
 tileTaps.push(cell);
}
function pipeKey(){
 if(!tileTaps.length||mode!=='pipes'||keys.size)return;
 const board=pipeBoard();
 if(!board){tileTaps.length=0;return}
 const cell=tileTaps.shift();
 if(cell==='flow')return 0xe000+code.ok;
 // Move only the cursor. The game still processes the normal 5 key,
 // including reveal, swap, liquid flow, victory and failure.
 game.H.set(cell,(board+0x12ac)>>1);
 return 0xe000+code.fire;
}
function playerView(){
 const W=game.W,manager=W[(0x2258e0+32)>>2],scene=W[(manager+0xd8)>>2];
 const player=W[(scene+0x20)>>2],cam=W[(scene+0x1c)>>2];
 if(!manager||!scene||!player||!cam||W[(player+0x2b8)>>2]!==cam||W[cam>>2]!==0x11ff8)return;
 return {player,cam,scene};
}

// Keep only positions, never a snapshot of gameplay. All coordinates are
// signed 16.16 values. The newest point tracks the player's actual feet,
// with earlier points spaced out so waiting in place cannot erase the trail.
const trail=[],RESCUE_MS=2000;
let area=null,sample=null,lostSince=null,lastCheck=0,landingChecks=0;
function resetGround(){
 area=sample=lostSince=null;lastCheck=landingChecks=0;trail.length=0;
}
function floorProbe(actor,caller,result,hit){
 // Center and three additional probes. Other actors share the result
 // buffer, so capture the player's result here, before another query.
 if(!result||mode!=='play'||(caller!==0xce74&&caller!==0xcee8&&caller!==0xcf64&&caller!==0xd010))return;
 const view=playerView();
 if(view?.player!==actor)return;
 // A miss with flag zero requests another probe, except on the last try.
 if(!hit&&!game.B[result]&&caller!==0xd010)return;
 const W=game.W,i=result>>2;
 sample={actor,hit,point:null};
 if(hit&&caller===0xce74&&W[i+6]>=32768){
   // The player places its camera origin one unit above this contact.
   sample.point=[W[i+2],W[i+3]+65536,W[i+4]];
 }
}
function groundArea(view){
 if(!view)return null;
 const W=game.W,m=W[0x225900>>2];
 return [W[(m+0xd8)>>2],view.player,view.cam,W[(m+12)>>2]].join('/');
}
function canWalk(view){
 if(mode!=='play'||!view||game.B[view.player+0x233]!==1)return false;
 const W=game.W,m=W[0x225900>>2],task=W[(m+0x138)>>2];
 // Task 8 allows walking during the theater script. Keep manual rescue.
 return task===13||task===8;
}
function nearby(a,b,units){
 return Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])<units*65536;
}
function markGround(point){
 const n=trail.length;
 if(n&&point.every((v,i)=>v===trail[n-1][i]))return;
 if(n>=2&&nearby(trail[n-1],trail[n-2],12))trail[n-1]=point;
 else trail.push(point);
 if(trail.length>9)trail.shift();
}
function recover(automatic){
 const view=playerView();
 if(stopped||!canWalk(view)||classify()!=='play'||area!==groundArea(view)||!trail.length){
   if(!automatic)send('notice','No safe position recorded here yet.');
   return;
 }
 const i=(view.cam+172)>>2,current=game.W.subarray(i,i+3);
 let n=trail.length-1;
 // The game may consider an invisible floor safe. Press again to back
 // up farther, even if it has already reported another hit at this spot.
 if(!automatic&&nearby(current,trail[n],1)){
   while(n>=0&&nearby(current,trail[n],6))n--;
   if(n<0){send('notice','No earlier position available here.');return}
 }
 const target=trail[n];
 // Don't reuse a marginal ledge on the strength of one frame of contact.
 while(n>0&&nearby(target,trail[n-1],6))n--;
 trail.length=n;lostSince=sample=null;landingChecks=3;
 clearKeys();
 game.W.set(target,i);
 send('rescued',automatic?'Auto rescue · Back on solid ground':'Returned to solid ground');
}
function trackGround(now){
 const view=playerView(),id=groundArea(view);
 if(area!==id){resetGround();area=id}
 if(!canWalk(view)){
   lostSince=null;
   if(mode!=='menu')resetGround();
   return;
 }
 const W=game.W,m=W[0x225900>>2];
 // Loading, scripted camera/weapon sequences and long gaps between
 // physics updates must never count towards a rescue.
 const scripted=W[(m+0x138)>>2]!==13||W[(m+0xa0)>>2]!==0;
 if(scripted||now-lastCheck>350)lostSince=null;
 if(!sample||sample.actor!==view.player)return;
 lastCheck=now;
 if(sample.hit){
   lostSince=null;
   const at=(view.cam+172)>>2;
   if(sample.point?.every((v,i)=>W[at+i]===v)){
     if(landingChecks&&--landingChecks)return;
     markGround(sample.point);
   }
   return;
 }
 if(landingChecks)landingChecks=3;
 if(!autoRescue||scripted||!trail.length)return;
 if(lostSince===null)lostSince=now;
 if(now-lostSince>=RESCUE_MS)recover(true);
}
function inPauseMenu(){
 const W=game.W,manager=W[0x225900>>2];
 return mode==='menu'&&!!manager&&!!W[(manager+0xfc)>>2];
}
// The 7705 player checks +1048 before acquiring a target. The pause
// menu uses its own halfword at +52 (1 on, 2 off).
function applyAutoLock(){
 if(mode!=='play'&&!inPauseMenu())return;
 const view=playerView();if(!view)return;
 const {player,scene}=view,{W,H}=game;
 const menu=W[(scene+24)>>2];
 if(menu&&W[menu>>2]===0x1202c)H[(menu+52)>>1]=autoLock?1:2;
 W[(player+1048)>>2]=Number(autoLock);
 if(!autoLock){
   W[(player+984)>>2]=0;  // active lock
   W[(player+1008)>>2]=0; // selected actor
 }
}
function applyLook(dt){
 const dx=lookDelta[0]+turnAxes[0]*dt*.135*lookRate;
 const dy=lookDelta[1]+turnAxes[1]*dt*.09*lookRate;
 if(!dx&&!dy)return;
 lookDelta.fill(0);
 if(mode!=='play'||classify()!=='play')return;
 const view=playerView();if(!view)return;
 const {player,cam}=view,W=game.W,f=(cam+0xb8)>>2;
 // The handset's two rotation routines turn about local axes in 10°
 // and 3° steps. Use the same 16.16 basis with continuous angles and a
 // level horizon. Reading the current pose preserves scripted camera moves.
 const x=W[f],y=W[f+1],z=W[f+2],rad=Math.PI/180;
 if(!Math.hypot(x,z))return;
 manualView=player;
 const yaw=Math.atan2(x,z)-dx*rad;
 const pitch=Math.max(-55*rad,Math.min(55*rad,Math.atan2(y,Math.hypot(x,z))-dy*rad));
 const c=Math.cos(yaw),s=Math.sin(yaw),u=Math.cos(pitch),v=Math.sin(pitch);
 W.set([s*u,v,c*u,-s*v,u,-c*v,-c,0,s].map(n=>Math.round(n*65536)),f);
 // Match the player's heading as well as the render camera.
 const h=(player+0x278)>>2,circle=360*65536;
 W[h]=((W[h]-Math.round(dx*65536))%circle+circle)%circle;
}
function moveStick(x,y){
 if(mode!=='play'||paused||stopped)return;
 const scale=Math.max(1,Math.hypot(x,y));
 stickAxes[0]=x/scale;stickAxes[1]=y/scale;
 for(const [id,value,negative,positive] of [['stickX',x,'strafeL','strafeR'],['stickY',y,'up','down']]){
   if(!value)release(id);
   else input(id,value<0?negative:positive,true);
 }
}
// The applet's keypad routine at 0xbea08 selects only one direction.
// Combine the stick axes at the native movement calls before the engine
// handles walls, stairs, collision response, pickups and triggers.
function movement(pc,r){
 if(mode!=='play')return;
 const returnTo=r[14]-BASE;
 if(pc===0xf51a0){
   if(returnTo===0xbebac)r[2]=Math.round(r[2]*(Math.abs(stickAxes[0])||1)*walkRate);
   return;
 }
 if(returnTo!==0xbea74&&returnTo!==0xbeae0)return;
 let [x,y]=stickAxes;
 if(!x&&!y){
   for(const k of keys.values()){
     if(k.action==='strafeL')x=-1;
     if(k.action==='strafeR')x=1;
   }
   if(!x){r[1]=Math.round(r[1]*walkRate);return}
   x*=Math.SQRT1_2;y=Math.SQRT1_2;
 }
 const W=game.W,cam=r[0];
 if(W[cam>>2]!==0x11ff8)return;
 const f=(cam+0xb8)>>2,p=(cam+0xac)>>2,right=(cam+0xd0)>>2;
 const len=Math.hypot(W[f],W[f+2])||65536;
 // Normalize in the ground plane so looking up does not slow a walk.
 r[1]=Math.round(r[1]*Math.abs(y)*65536*walkRate/len);
 if(x){
   W[p]+=Math.round(6*x*walkRate*W[right]);
   W[p+2]+=Math.round(6*x*walkRate*W[right+2]);
 }
}
// The scene owns a writable Vita-Chamber record (XYZ and yaw in 16.16).
// Direct launches skip the campaign trigger that replaces the arrival point.
function revivalPoint(){
 const {W}=game,m=W[0x225900>>2],scene=W[(m+216)>>2];
 const ptr=scene&&W[(scene+560)>>2];
 return ptr?W.subarray(ptr>>2,(ptr>>2)+4):null;
}
function seedRevival(view,previous){
 const point=revivalPoint();
 // Leave any native checkpoint set during loading alone. Later chamber
 // activations overwrite this fallback normally.
 if(!point||(combat<0&&!previous?.every((v,i)=>v===point[i])))return;
 const i=(view.cam+172)>>2,w=game.W;
 point.set(w.subarray(i,i+3));
 point[3]=Math.round(Math.atan2(w[i+3],w[i+5])*180/Math.PI*65536);
}
function classify(){
 // The applet's game manager owns the active resource list, cutscene
 // and pause flags.
 const W=game.W,p=W[(0x2258e0+32)>>2]>>2;
 if(!p)return 'menu';
 const field=off=>W[p+(off>>2)];
 if(field(0xfc)||!field(0xc))return 'menu';
 // Scene 14 is the handset's revival prompt. At zero HP state 18
 // plays the death fade. Automatic first aid can also reach zero briefly.
 const scene=field(0xd8);
 if(scene){
   const state=game.B[scene+0x21c],player=W[(scene+32)>>2];
   if(state===14)return 'revive';
   if(state===18&&player&&game.H[(player+332)>>1]===0)return 'dying';
 }
 if(field(0x48)===0)return field(0x138)===11?'loading':'film';
 // Gene Bank stations need directional input and both soft keys.
 if(field(0x138)===25)return 'menu';
 // Circus of Values, Power to the People and Gatherer's Garden use
 // scene state 7 within task 13. The shop pointer survives closing.
 if(field(0x138)===13&&field(0xd8)&&game.B[field(0xd8)+0x21c]===7)return 'menu';
 // A gene pickup leaves the task in play while the handset waits for
 // OK, directional selection and LSK. Show the actual menu controls.
 if(field(0x138)===13&&field(0xd8)&&W[(field(0xd8)+704)>>2])return 'menu';
 if(field(0x138)===100)return hackMode(hackBoard());
 const escort=journey?.boss?.escort;
 if(escort&&!escort.friendly&&game.B[escort.actor+329]===2&&!field(112))return 'hack';
 // LOWER_WEAPON also sets +0xa0 on the way into Footlight Theater.
 // Follow the applet's walk check at 0x649f8 so the player can still
 // cross the balcony while Atlas speaks. The intro disables walking.
 if(field(0xa0)){
   const view=playerView();
   if(!view||game.B[view.player+0x233]!==1)return 'story';
 }
 return 'play';
}
// Slots 0–4 are weapons, 5–7 are plasmids. The handset stores separate
// current indices and an animation request shared by the two hands.
let pendingGear=null,choosing=false;
function gearState(){
 if(mode!=='play'||entering||stopped||journey?.boss?.take||journey?.arena&&!journey.released)return;
 const p=playerView()?.player;
 if(!p)return;
 const {B,W}=game,slots=[];
 for(let i=0;i<8;i++){
   const item=W[(p+504+4*i)>>2];
   if(item&&B[item+(i<5?91:86)]===1)slots.push(i);
 }
 const weapon=W[(p+540)>>2],hand=B[p+560],rounds=[];
 let ammo=null;
 if(hand===1&&weapon>0&&slots.includes(weapon)&&weapon<5){
   const gun=W[(p+504+4*weapon)>>2],base=8+3*(weapon-1);
   ammo=base+B[gun+148];
   for(let i=0;i<(weapon===4?1:3);i++){
     const addr=gun+102+16*i;
     rounds.push({id:base+i,clip:game.H[(addr+2)>>1],reserve:game.H[addr>>1]});
   }
 }
 return {slots,weapon,plasmid:5+W[(p+544)>>2],hand,ammo,rounds};
}
function chooseGear(slot){
 if(slot===null){
   if(!paused&&gearState()){choosing=true;clearTimeout(interval)}
   return;
 }
 if(!choosing)return;
 choosing=false;
 const state=gearState();
 if(!paused&&state?.rounds.some(r=>r.id===slot&&(r.clip||r.reserve))){
   pendingGear=state.ammo===slot?null:{action:'ammo',slot,p:playerView().player,ticks:0};
 }else if(!paused&&state?.slots.includes(slot)){
   const hand=slot<5?1:2,action=hand===1?'weapon':'plasmid';
   if(state.hand!==hand||state[action]!==slot)
     pendingGear={hand,action,index:slot%5,p:playerView().player,ticks:0};
 }
 if(!paused&&!stopped){last=performance.now();interval=setTimeout(run,20)}
}
function equipStep(){
 const q=pendingGear;
 if(!q)return;
 if(mode!=='play'||playerView()?.player!==q.p||++q.ticks>30){pendingGear=null;return}
 if(q.action==='ammo'){
   // Let the game switch magazines and update its own HUD. Stop on a
   // weapon change, empty selection or successful switch.
   const state=gearState();
   if(state?.ammo===q.slot||!state?.rounds.some(r=>r.id===q.slot&&(r.clip||r.reserve))){
     pendingGear=null;return;
   }
   if(q.ticks%6===1)input('equip','ammo',true);
   return;
 }
 const {B}=game,p=q.p;
 if(B[p+558]||B[p+559]!==B[p+560]){
   // +557 is the destination, consumed at the end of the lowering animation.
   if(B[p+559]===q.hand){B[p+557]=q.index;q.started=true}
 }else if(q.started)pendingGear=null;
 else if(q.ticks%4===1)input('equip',q.action,true);
}

function draw(){
 const native=game.screen(),pixels=native.slice(),mask=new Uint8Array(pixels.length);
 if(journey?.sentries&&mode==="play")for(const s of journey.sentries)voltageFX(pixels,s,playerView());
 if(journey?.boss?.shade)shadeEnd(pixels,journey.boss.shade);if(journey?.arena&&mode==='play')voltageFX(pixels,journey.boss,playerView());if(journey?.arena&&!journey.released&&mode==='play')openingFX(pixels,journey);
 // Keep both native HUD and host effects out of the scaled 3D pass.
 for(let i=0;i<pixels.length;i++)mask[i]=SCENE.c[i]===pixels[i]+1;
 // Peel native HUD pixels off the last rasterized scene before upscaling.
 const width=mode==='play'&&viewport!==320&&SCENE.squeeze!==1?viewport:320;
 let hud;
 if(width!==320){
   hud=new Uint32Array(pixels.length);
   for(let i=0;i<pixels.length;i++)if(!mask[i]&&SCENE.c[i]&&native[i]===pixels[i]){
     hud[i]=pixels[i]+1;
     pixels[i]=SCENE.c[i]-1;mask[i]=1;
   }
 }
 let output={data:pixels,mask};
 if(mode==='play'&&SCENE.scale>1){
   output=composeScene(pixels,mask);
 }
 const gearInfo=gearState();
 if(hud){
   // The scene owns the native message controller. Audio diary playback
   // (0x11f7e8) and goal alerts (0x121000) set adjacent active flags.
   const scene=playerView()?.scene,messages=scene&&game.W[(scene+36)>>2];
   const diary=messages&&game.W[(messages+0x112e8)>>2]===1;
   const goal=messages&&game.W[(messages+0x112ec)>>2]===1;
   output=wideFrame(output,hud,width,gearInfo,native,diary,goal);
 }
 SCENE.c.fill(0);
 postMessage({type:'frame',viewUpdated,...output,mode,gearInfo,pauseMenu:inPauseMenu(),arrow:mode==='play'&&journey?journey.arrow:null},[output.data.buffer,output.mask.buffer]);
}
function input(id,action,held){if(journey?.boss?.take)return;if(held&&mode==='play'&&journey?.arena&&!journey.released&&drainInput(action))return;
 if(!game||stopped||paused||entering)return;
 let cur=keys.get(id);
 if(!held){if(cur&&cur.frames&&game.now>=cur.until)release(id);else if(cur)cur.up=true;return}
 if(mode==='dying'||mode==='hackWait')return;
 if(mode==='revive'&&action!=='ok'&&action!=='num5')return;
 if(mode==='title'&&action!=='ok'&&action!=='num5')return;
 if(journey&&(action==='use'||action==='num0')&&storyUse(playerView()))return;
 if(mode==='pipes'&&action==='ok'&&tileTaps.length){
   if(tileTaps.at(-1)!=='flow')tileTaps.push('flow');
   return;
 }
 if(mode==='pipes')tileTaps.length=0; // manual cursor controls take priority
 if(cur&&cur.action===action&&!cur.up)return;
 if(cur)release(id);
 const k=0xe000+(action.startsWith('num')?0x21+Number(action.slice(-1)):
     ((mode==='play'||mode==='pipes')&&motion[action])||code[action]);
 if(!Number.isFinite(k))return;
 const first=![...keys.values()].some(x=>x.k===k);
 const repeat=mode==='pipes'&&motion[action]?game.now+320:0;
 // A held 1 or 3 opens the handset carousel, which expects keypad navigation.
 // Give every input device a single game tick per switch, including remaps.
 const cycle=id==='equip'||mode==='play'&&(k===0xe022||k===0xe024);
 // Two quick worker ticks can total 66 ms, just short of a handset
 // menu poll. Keep each tap through a full poll before the next notch.
 const until=inPauseMenu()?game.now+75:0;
 keys.set(id,{action,k,frames:0,up:cycle,repeat,until});
 if(first)game.key(k,true);
 if(mode==='title'){
   last=performance.now();
   mode='menu';run();
 }
}
function release(id){
 const k=keys.get(id)?.k;keys.delete(id);
 if(k&&![...keys.values()].some(x=>x.k===k))game.key(k,false);
}
function clearKeys(){resetAxes();for(const id of [...keys.keys()])release(id);boost=false}
function updateMode(){
 const next=classify();
 if(next!==mode){
   if(next==='dying'||next==='revive'||mode==='revive')clearKeys();
   resetAxes();
   if(next!=='play'&&next!=='menu')manualView=0;
   for(const [id,item] of keys)if(motion[item.action]||item.action.startsWith('strafe'))release(id);
   mode=next;
   applyAutoLock();
 }
}
function run(){
 clearTimeout(interval);
 if(stopped||paused||mode==='title')return;
 try{
   const start=performance.now();
   viewUpdated=false;
   SCENE.squeeze=mode==='play'?320/viewport:1;
   beginScene(mode==='play'?renderScale:1,mode==='play'&&bilinear);
   // Insert a draw between normal worker ticks. No extra timer polls,
   // AI steps, trigger processing or input repeats at 60 FPS.
   const elapsed=start-last;
   if(extraDraw&&viewRate===60&&elapsed<FRAME_MS-2&&eyePose&&canWalk(playerView())&&classify()==='play'){
     extraDraw=false;
     offsetMS=Math.max(0,elapsed);
     applyLook(offsetMS);
     const manager=game.W[0x225900>>2];
     game.cpu.call(0x9f9f4,game.W[(manager+216)>>2]);
     draw();
     interval=setTimeout(run,Math.max(0,deadline-performance.now()));
     return;
   }
   extraDraw=false;
   let dt=Math.max(18,Math.min(95,Math.round(start-last)));last=start;
   const fast=mode==='loading'||boost||!!entering;
   if(fast)dt=boost?105:58;
   if(journey?.boss?.take && renderDefeat(journey.boss,dt)){
     draw();interval=setTimeout(run,Math.max(0,40-(performance.now()-start)));return;
   }
   if(journey?.drain)setDrainCamera();
   if(menuSteps.length&&inPauseMenu()&&!keys.size){
     const step=menuSteps.shift();
     input('wheel',step,true);input('wheel',step,false);
   }
   if(mode==='play')applyAutoLock();
   equipStep();applyLook(Math.max(0,dt-offsetMS));offsetMS=0;
   // The puzzle consumes direction edges, unlike walking. Leave time
   // for a one-cell nudge before repeating a held stick or arrow.
   if(mode==='pipes'&&keys.size===1){
     const key=keys.values().next().value;
     if(key.repeat&&!key.up&&game.now>=key.repeat){
       game.key(key.k,false);game.key(key.k,true);key.repeat=game.now+135;
     }
   }
   const tileKey=pipeKey();
   if(tileKey)game.key(tileKey,true);
   if(!journey?.arena)selectDaddy();sample=null;game.tick(dt);restoreGrip();restoreArm(journey?.boss);
   if(inPauseMenu()){
     // Options updates the player's flag in the same tick as the menu label.
     const view=playerView(),menu=view&&game.W[(view.scene+24)>>2];
     if(menu&&game.W[menu>>2]===0x1202c&&game.B[menu+4]===2){
       const enabled=game.H[(menu+52)>>1]===1;
       if(enabled!==autoLock){
         autoLock=enabled;applyAutoLock();send('autoLock',enabled);
       }
     }
   }
   if(tileKey)game.key(tileKey,false);
   if(exiting){if(campaign)resumeCampaign();else load('title');return}
   for(const [id,key] of keys){
     key.frames++;
     if(key.up&&game.now>=key.until)release(id);
   }
   if(entering){
     const m=game.W[0x225900>>2],view=playerView();
     if(++entering.ticks>480)throw Error('The selected level did not finish loading');
     // Wait for the opening fade and inventory restoration to finish.
     if(view&&classify()==='play'&&game.B[view.player+0x233]===1&&game.W[(m+312)>>2]===13){
       equipMap(game,view.player,entering.slot);
       seedRevival(view,entering.previous);
       atEntrance(view);
       if(combat>=0)combatStart(view);
       entering=null;send('levelReady',devMaps[devMap]);
     }
   }
   if(!entering){
     updateMode();
     if(journey?.arena)supportArena();trackGround(start);
     if(journey?.sentries&&canWalk(playerView()))for(const s of journey.sentries){s.clock+=dt;escortTick(s,playerView(),dt)}
     if(journey?.arena)fontaineTick(playerView(),dt);if(journey&&!journey.boss?.take)updateObjective();
     if(combat<0&&campaign&&devMap<partTwoStart&&mode==='play'){
       const map=game.W[(game.W[0x225900>>2]+264)>>2];
       if(map!==devMap&&map>=0&&map<partTwoStart){devMap=map;send('dev',devMaps[map])}
     }
     draw();
   }
   const cost=performance.now()-start;
   extraDraw=viewRate===60&&!fast&&eyePose!==null&&cost<FRAME_MS/2&&canWalk(playerView());
   // Keep fractional deadlines across timer wakeups. Rebase after stalls
   // so a slow device never runs a burst of catch-up simulation ticks.
   if(!fast&&mode==='play'&&viewRate){
     if(deadline===null||Math.abs(start-deadline)>FRAME_MS/3)deadline=start;
     deadline+=FRAME_MS;
     const next=extraDraw?deadline-FRAME_MS/2:deadline;
     interval=setTimeout(run,Math.max(0,next-performance.now()));
   }else{
     deadline=null;
     interval=setTimeout(run,fast?1:Math.max(0,(mode==='play'?33:36)-cost));
   }
 }catch(err){fail(err)}
}
function clearSession(){
 choosing=false;pendingGear=null;
 resetGround();
 clearTimeout(interval);exiting=false;keys.clear();resetAxes();manualView=0;boost=false;stopped=false;
 send('silence');
}
function presentSession(){
 applyAutoLock();
 for(const [id,obj] of game.objects){
   if(obj.stops>game.now&&obj.clip)send('sound',[id,obj.clip,obj.volume]);
 }
 draw();last=performance.now();
 if(!paused&&mode!=='title')interval=setTimeout(run,35);
}
function load(which){
 if(campaign){resumeCampaign();return}
 clearSession();
 game.restore(files[which]);
 if(saved)files['savedata.dat']=saved.slice();
 mode=which==='title'?'title':classify();
 presentSession();
}
// Reuse the CPU and ROM. Suspend the campaign between callbacks, retaining
// its virtual files, including unsaved progress and the rescue trail. Dev
// saves live only in the temporary directory until the next map launch.
function switchFiles(directory){
 for(const name of Object.keys(files))delete files[name];
 Object.assign(files,directory);
}
let combat=-1,standard,enhanced,hdActive;
function installEncounter(pack,k){
 const old=files[pack],data=files['combat'+combat],w=game.W;
 const out=new Uint8Array(old.length+8+data.length);
 out.set(old);out.set(old.subarray(w[k+3],w[k+3]+8),old.length);
 new DataView(out.buffer).setUint32(old.length+2,data.length,true);
 out.set(data,old.length+8);files[pack]=out;
 w[k+1]=data.length;w[k+3]=old.length;
}
function launchLevel(index,transfer,test=-1,hd=true){
 if(!game||!Number.isInteger(index)||index<0||index>=devMaps.length)return;
 clearKeys();
 if(!campaign)campaign={state:game.snapshot(),directory:{...files},mode,manualView,area,trail:trail.slice(),landingChecks};
 clearSession();combat=test;
 const source=combat<0?baseFiles:hd?enhanced:standard;
 hdActive=source.arrival===enhanced.arrival;
 switchFiles(source);send('combat',combat);
 game.restore(files.arrival);
 const slot=combat>=0&&combat<3?6:Math.min(index,partTwoStart-1);
 devMap=index;mode='loading';entering={ticks:0,slot,previous:revivalPoint()?.slice()};
 beginStory(index,transfer);
 send('dev',devMaps[index]);
 if(index>=partTwoStart)mountArea(game,files,index-partTwoStart,transfer?.back);
 if(combat>=0){
   if(combat<3)mountArea(game,files,0);
   else if(combat===3)installEncounter('bio6.dat',2719932>>2);
   else {journey.stages=[];journey.released=true}
 }
 if(!journey?.arena)selectDaddy();
 enterMap(game,slot);
 last=performance.now();
 if(!paused)interval=setTimeout(run,1);
}
function resumeCampaign(){
 if(!campaign)return;
 clearSession();switchFiles(campaign.directory);
 game.restore(campaign.state);
 ({mode,manualView,area,landingChecks}=campaign);
 trail.push(...campaign.trail);
 combat=-1;hdActive=baseFiles.arrival===enhanced.arrival;send('combat',-1);
 entering=campaign=devMap=null;
 journey=null;send('objective',null);send('dev',null);presentSession();
}
function fail(e){
 if(campaign){
   console.error(e);resumeCampaign();
   send('notice','Level test stopped. Your previous game is back.');return;
 }
 stopped=true;clearTimeout(interval);send('error',String(e));console.error(e)
}
// Append enhanced entries without moving any original bytes. The title and
// arrival snapshots contain the guest's cached file offsets and lengths.
let daddySlots=[];
function selectDaddy(){
 if(!hdActive||!daddySlots.length)return;
 const w=game.W,m=w[0x225900>>2];
 if(!m)return;
 // In the main campaign, the manager changes maps before devMap is updated.
 const index=devMap>=7?devMap:w[(m+264)>>2];
 const rosie=[4,5,9,12].includes(index);
 for(const [k,bouncer,variant] of daddySlots){
   const [length,offset]=rosie?variant:bouncer;
   if(w[k+3]!==offset){w[k+1]=length;w[k+3]=offset}
 }
}
function enhancedFiles(files){
 if(!files['enhanced.bin'])return;
 const rows=JSON.parse(new TextDecoder().decode(files['enhanced.json']));
 const bytes=files['enhanced.bin'];
 for(const i of new Set(rows.map(r=>r[0]))){
   const name='bio'+i+'.dat',original=files[name];
   const group=rows.filter(r=>r[0]===i);
   const pack=new Uint8Array(original.length+group.reduce((n,r)=>n+r[5]+8,0));
   pack.set(original);
   let pos=original.length;
   for(const [,addr,size,off,src,len,kind,key] of group){
     pack.set(bytes.subarray(src,src+8+len),pos);
     if(kind==='rosie'){
       // The Nokia helmet already has painted lights. Reuse Rosie's
       // zero-area mask for the low-detail pack only. Leave the draw
       // slot available for Fontaine's private restraint replacement.
       if(key==='bigdaddy_bouncer_mask.m3d'){
         if(size!==len)throw Error('Unexpected Bouncer mask size');
         standard[name]=original.slice();
         standard[name].set(bytes.subarray(src+8,src+8+len),off+8);
       }
       const v=new DataView(files.arrival.buffer,files.arrival.byteOffset);
       const p=v.getUint32(0,true)+8+addr;
       daddySlots.push([addr>>2,[v.getUint32(p+4,true),v.getUint32(p+12,true)],[len,pos]]);
     }else for(const snap of [files.title,files.arrival]){
       const v=new DataView(snap.buffer,snap.byteOffset,snap.length);
       const p=v.getUint32(0,true)+8+addr;
       if(v.getUint32(p+4,true)!==size||v.getUint32(p+12,true)!==off)throw Error('Invalid graphics entry: '+key);
       v.setUint32(p+4,len,true);v.setUint32(p+12,pos,true);
     }
     pos+=8+len;
   }
   files[name]=pack;
 }
}
self.onmessage=({data:m})=>{
 try{
   if(m.type==='init'){
     autoLock=m.autoLock===true;
     setPreferences(m.preferences);
     standard={...m.files};enhanced={...standard,title:standard.title.slice(),arrival:standard.arrival.slice()};
     enhancedFiles(enhanced);hdActive=m.enhanced!==false;
     Object.assign(m.files,hdActive?enhanced:standard);
     saved=m.save;files=m.files;baseFiles={...files};
     game=machine(files['bio3d.mod'],files,{
       recordEye,renderView,blendPose,blendTranslation,movement,floorProbe,partTwo:()=>!!journey,
       manualLook:player=>mode==='play'&&manualView!==0&&manualView===player,
       warn:(...args)=>console.debug('BREW',...args),
       save:(name,b)=>{if(!campaign&&name==='savedata.dat'){saved=b?.slice();send('save',saved)}},
       sound:(...args)=>send('sound',args),exit:()=>{exiting=true}
     });
     load('title');
   }else if(m.type==='combat')launchLevel([1,3,3,4,16,16][m.data.index],null,m.data.index,m.data.hd);
   else if(m.type==='level')launchLevel(m.data);
   else if(m.type==='chapter')startChapter(m.data);
   else if(m.type==='digits')enterDigits(m.data);
   else if(m.type==='resumeCampaign')resumeCampaign();
   else if(m.type==='gear')chooseGear(m.data);
   else if(m.type==='wheel'){
     if(inPauseMenu()&&!paused&&menuSteps.length<4&&['up','down'].includes(m.data))menuSteps.push(m.data);
   }
   else if(m.type==='autoLock'){autoLock=m.data===true;applyAutoLock()}
   else if(m.type==='viewport')viewport=Number.isFinite(m.data)?Math.max(240,Math.min(960,Math.round(m.data))):320;
   else if(m.type==='preferences')setPreferences(m.data);
   else if(journey?.boss?.take&&['move','recover','boost'].includes(m.type))return;else if(m.type==='key')input(...m.data);
   else if(m.type==='recover')recover(false);
   else if(m.type==='hackChoice')chooseHack(m.data);
   else if(m.type==='hackContinue'){
     if(mode==='hack'&&(hackMode(hackBoard())==='hack'||journey?.boss?.escort&&game.B[journey.boss.escort.actor+329]===2)){
       input('continuePage','ok',true);input('continuePage','ok',false);
     }
   }
   else if(m.type==='tile')queueTile(m.data);
   else if(m.type==='move'&&m.data.every(Number.isFinite))moveStick(...m.data);
   else if(m.type==='turn'&&mode==='play'&&!paused&&!stopped&&m.data.every(Number.isFinite)){
     turnAxes[0]=m.data[0];turnAxes[1]=m.data[1];
   }
   else if(m.type==='look'&&mode==='play'&&!stopped&&!paused&&m.data.every(Number.isFinite)){
     lookDelta[0]+=m.data[0]*lookRate;lookDelta[1]+=m.data[1]*lookRate;
   }
   else if(m.type==='clear')clearKeys();
   else if(m.type==='boost')boost=m.data;
   else if(m.type==='load')load(m.data);
   else if(m.type==='pause'){
     choosing=false;paused=m.data;lostSince=null;clearKeys();clearTimeout(interval);last=performance.now();
     if(!paused&&mode!=='title')interval=setTimeout(run,30);
   }
 }catch(e){fail(e)}
};

// Restore square pixels and anchor HUD groups without stretching text.
// Keep the dialogue band together, including its radio portrait.
function wideFrame(src,hud,width,gear,native,diary,goal){
 const scale=src.data.length===76800?1:SCENE.scale;
 const stride=width*scale,rows=240*scale;
 const data=new Uint16Array(stride*rows),mask=new Uint8Array(data.length);
 const columns=new Uint16Array(stride);
 for(let x=0;x<stride;x++)columns[x]=Math.floor((x+.5)*320/width);
 for(let y=0;y<rows;y++){
   const row=y*320*scale;
   for(let x=0,t=y*stride;x<stride;x++,t++){
     const j=row+columns[x];
     data[t]=src.data[j];mask[t]=src.mask[j];
   }
 }
 const margin=Math.max(0,Math.min(15,(width-320)>>2));
 // The radio has the same brass top rail and dark bottom edge for
 // every speaker. Test the original pixels even on a black background.
 const radio=native&&native[185*320+302]===0xb388&&native[227*320+302]===0x2902;
 if(radio||diary){
   // The diary portrait slides in and shrinks beside a tape reel.
   // Its left brass rail covers some of the subtitle plate during entry.
   let portrait=290;
   if(diary){
     portrait=289;
     for(let x=240;x<289;x++){
       if(native[194*320+x]===0xeed5&&native[195*320+x]===0xeed5){
         portrait=x;break;
       }
     }
   }
   const top=diary?162:170,baseline=diary?194:192;
   // The handset pre-blends the subtitle plate into the 3D scene.
   // Recover white font pixels only. Shade the destination independently
   // at render resolution so the old view cannot travel with the text.
   // Size the name strip from its glyphs so longer names also fit.
   let nameLeft=290;
   for(let i=229*320;i<hud.length;i++)if(hud[i]===65536)nameLeft=Math.min(nameLeft,i%320);
   const left=Math.max(0,width-320-margin);
   const ratio=Math.min(1,width/320);
   for(let dy=0;dy<(240-top)*scale;dy++){
     const y=top+Math.floor(dy/scale);
     for(let dx=0;dx<Math.min(320,width)*scale;dx++){
       const x=Math.floor(dx/(scale*ratio)),i=y*320+x;
       const dest=((top-141)*scale+dy)*stride+left*scale+dx;
       const plate=y>=baseline&&y<226&&x>=5&&x<Math.min(285,portrait);
       const name=y>=228&&x>=nameLeft-2;
       if(plate||name){
         if((plate?native[i]+1:hud[i])===65536){
           data[dest]=0xffff;mask[dest]=0;
         }else data[dest]=(data[dest]&0xe79c)>>>2;
       }else if(diary&&x>=portrait&&y<=227){
         if(hud[i]){data[dest]=native[i];mask[dest]=0}
       }else if(!diary&&x>=290&&x<=317&&y<=227){
         if((y>=186&&y<=226)||hud[i]){
           data[dest]=native[i];mask[dest]=0;
         }
       }
     }
   }
   // Leave independent center prompts and top status bars in their lanes.
   for(let y=top;y<240;y++)hud.fill(0,320*y+(y<baseline?portrait:0),320*(y+1));
 }
 // The native ammo selector replaces the lower-left subtitle strip.
 // Look for its solid circular badge, not sparse text or the dark caption plate.
 let badge=0;
 for(let y=201;y<221;y++)for(let x=10;x<30;x++)if(hud[320*y+x]>0x7000)badge++;
 // Plasmid plates start at (224,192). Move the complete badge with
 // its name. A radio portrait can occupy the same corner during speech.
 const ammo=badge>130;
 let emblem=0;
 if(gear?.hand===2)for(let y=198;y<214;y++)for(let x=228;x<244;x++)if(hud[y*320+x])emblem++;
 const plasmid=emblem>160&&!hud.subarray(192*320,240*320).some((v,i)=>v&&i%320<215);
 // Find a blank scanline above captions so a taller portrait or label
 // never gets split by a fixed subtitle baseline.
 let caption=240;
 if(!ammo&&!plasmid&&hud.subarray(205*320).some(Boolean)){
   caption=195;
   while(caption>140&&hud.subarray((caption-1)*320,caption*320).some(Boolean))caption--;
 }
 for(let i=0;i<hud.length;i++)if(hud[i]){
   const x=i%320,y=i/320|0;
   const rounds=ammo&&y>=188&&x<165;
   const power=plasmid&&y>=188&&x>=215;
   // The 159px goal banner (x=161..319) overlaps the compass and
   // slides across both HUD cutoffs. Keep them together at native scale.
   const center=(width-320)>>1;
   const shift=goal&&y<64&&x>=90?Math.min(center,width-320):
     rounds?width-165-margin:y<60&&x<90?margin:power||y<60&&x>=230?width-320-margin:center;
   const row=rounds||power?y-153:y>=caption?y-32:y;
   if(x+shift<0||x+shift>=width)continue;
   for(let j=0;j<scale;j++){
     const p=(row*scale+j)*stride+(x+shift)*scale;
     data.fill(hud[i]-1,p,p+scale);mask.fill(0,p,p+scale);
   }
 }
 return {data,mask,width:stride};
}
