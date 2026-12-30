# One identical mono mix for the two comparison videos. Times use the
# gameplay clock before opening trim and the single frozen wheel insert.
import json,subprocess,wave
import numpy as np
rate=48000
mix=np.zeros((648*2-36+42)*800)
bank={name[:-4]:(offset,size) for offset,size,_,name in json.load(open('clips.json')).values() if name.endswith('.qcp')}
data=open('clips.bin','rb').read()
cache={}
def overlay(track,t,key,level,limit=8):
 if key not in cache:
  a,n=bank[key]
  raw=subprocess.check_output(['ffmpeg','-loglevel','error','-f','mp3','-i','pipe:0','-ar',str(rate),'-ac','1','-f','f32le','-'],input=data[a:a+n])
  v=np.frombuffer(raw,dtype='<f4')
  cache[key]=v/max(abs(v).max(),.001)
 index=round(t*rate)
 v=cache[key][:min(len(track)-index,round(limit*rate))].copy()
 pad=min(len(v)//2,960)
 v[:pad]*=np.linspace(0,1,pad);v[-pad:]*=np.linspace(1,0,pad)
 track[index:index+len(v)]+=v*level

def sound(t,key,level,limit=8):
 overlay(mix,t-.6+(.7 if t>=266/30 else 0),key,level,limit)
events=json.load(open('old.events'))
fired=[]
for at,channel,k,volume,name in events:
 if name in ['incinerate.qcp','electrobolt.qcp','enemy_electrocuted.qcp','shotgun_fire.qcp']:
  if name=='shotgun_fire.qcp': fired.append(at/1000)
  sound(at/1000,name[:-4],.31 if name=='enemy_electrocuted.qcp' else .82)
# The single-channel handset player drops some overlapping cues.
for t in (11.87,13.17,14.43,15.63,18.80,20.10):
 if all(abs(t-x)>.25 for x in fired):sound(t,'shotgun_fire',.82)
for t in (.61,1.36):sound(t,'big_daddy_walk',.32)
sound(2.12,'big_daddy_roar',.36)
sound(8.86,'menu_selection',.22,.48)
sound(9.10,'equip_weapon',.48)
sound(10.39,'equip_weapon',.33)
for start,end in [(156,179),(192,215),(274,320),(400,439),(472,498),(509,537),(545,565),(578,600)]:
 for step in range(start+2,end,11):sound(step/30,'player_footstep',.18)
for t in (10.36,10.93,11.67,12.24):sound(t,'big_daddy_run',.35)
sound(15.82,'big_daddy_roar',.32)
for t in (16.63,17.24,17.88):sound(t,'equip_weapon',.34,.5)
sound(20.42,'body_slam',.42)
mix[-7200:]*=np.linspace(1,0,7200)
mix*=.85/max(abs(mix))
def save(name,track):
 with wave.open(name,'wb') as w:
  w.setparams((1,2,rate,len(track),'NONE','NONE'))
  w.writeframes((track*32767).astype('<i2').tobytes())

save('combat.wav',mix)
# Each opening shot lasts four seconds. Use environmental effects from
# the local sound bundle on both sides and fade into the existing fight.
intro=np.zeros(8*rate)
overlay(intro,0,'waterfall',.28,4)
overlay(intro,.55,'pipe_squeaking_bg',.16)
overlay(intro,3.74,'water dripping',.32)
overlay(intro,4.4,'pipe_scrape',.15)
intro[-12000:]*=np.linspace(1,0,12000)
save('version.wav',np.concatenate((intro,mix)))
