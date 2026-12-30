// Exercise the real worker with identical input and a 30 Hz virtual clock.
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
 console.log(level==='0'?'1A':'5A',before.changes,'->',after.changes,'changes in 59 intervals, identical gameplay camera trace');
}
