// Exercise the real worker with identical input and 30 and 60 Hz virtual clocks.
// Only the guest image is counted. A moving Part 2 HUD can hide repeated frames.
const assert=require('node:assert/strict'),path=require('node:path');
const {spawnSync}=require('node:child_process');
function replay(level,mode){
 const test=spawnSync(process.execPath,[path.join(__dirname,'compare_graphics/fps.cjs'),level,mode],
   {encoding:'utf8',env:{...process.env,CHECK_FPS:'1'}});
 if(test.error)throw test.error;
 assert.equal(test.status,0,test.stderr);
 return JSON.parse(test.stderr);
}
for(const level of ['0','7']){
 const before=replay(level,'original'),after=replay(level,'smooth');
 assert.deepEqual(after.trace,before.trace,'Camera position or basis drifted');
 assert.notDeepEqual(before.trace[0].slice(0,3),before.trace.at(-1).slice(0,3));
 assert(before.changes>=22&&before.changes<=30,'Expected the original 13 Hz cadence');
 assert.equal(after.changes,59,'Expected a new view on every pan sample');
 const high=replay(level,'60');
 assert.equal(high.changes,119,'Expected a distinct camera view on each 60 Hz pan sample');
 // Half-sized look inputs can round differently in the 16.16 camera.
 for(const [i,point] of after.trace.entries()){
   const other=high.trace[2*i+1];
   assert(Math.hypot(...point.slice(0,3).map((x,k)=>x-other[k]))<65536/100,'Movement speed changed at 60 Hz');
 }
 console.log(level==='0'?'1A':'5A',before.changes,'->',after.changes,'changes in 59 intervals and 119 in 119 intervals at 60 Hz');
}
for(const mode of ['smooth','60'])replay('combat',mode);
console.log('Combat poses, guest mesh restoration and delayed timer pacing passed.');
