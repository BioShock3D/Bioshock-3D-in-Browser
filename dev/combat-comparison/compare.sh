#!/bin/bash
set -euo pipefail
scripts=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$scripts/../../outputs/comparison"
cd "$scripts/../../outputs/comparison"
if [[ ${1:-} != encode ]]; then
 for key in old rate new; do node "$scripts/fight.cjs" "$key" 2>"$key.log"; done
 node "$scripts/dial.cjs" old rate new
 for scene in Landing Teddy-Bear; do
   for side in old new; do
     node "$scripts/../compare_graphics/capture.cjs" "$scene" enhanced "$side" >"$scene-$side.raw"
   done
 done
fi
cmp old.log rate.log
cmp old.log new.log
cmp old.events new.events
cmp old.events rate.events
python3 "$scripts/mix.py"
for key in old rate new; do
 test "$(wc -c < "$key.raw")" = $((648*2*320*240*2))
 python3 - "$key" <<'PY'
import sys
key=sys.argv[1]
with open(key+'.wheel','wb') as out:
 for j,n in [(0,10),(3,32)]:
  data=open(key+str(j)+'.rgb','rb').read()
  assert len(data)==960*720*3
  for i in range(n):out.write(data)
PY
done
render(){
local tag=$1 title1=$2 title2=$3 sub1=$4 sub2=$5 dest=$6
local raw=(-f rawvideo -pix_fmt rgb565le -s 320x240 -r 60)
local wheel=(-f rawvideo -pix_fmt rgb24 -s 960x720 -r 60)
local audio=combat.wav graph='' sequence='[p][w][q]concat=n=3:v=1:a=0'
local extra=()
if [[ $tag == old ]]; then
 audio=version.wav
 for scene in Landing Teddy-Bear; do
   for side in old new; do
     file="$scene-$side.raw"
     test "$(wc -c <"$file")" = $((240*320*240*2))
     extra+=("${raw[@]}" -i "$file")
   done
 done
 graph='[5:v][6:v]hstack,scale=1920:720:flags=neighbor,format=yuv444p,setsar=1[landing];
 [7:v][8:v]hstack,scale=1920:720:flags=neighbor,format=yuv444p,setsar=1[bear];'
 sequence='[landing][bear][p][w][q]concat=n=5:v=1:a=0'
fi
ffmpeg -loglevel error -y -filter_complex_threads 3 "${raw[@]}" -i "$tag.raw" "${raw[@]}" -i new.raw "${wheel[@]}" -i "$tag.wheel" "${wheel[@]}" -i new.wheel -i "$audio" "${extra[@]}" -filter_complex "
$graph
[0:v][1:v]hstack,scale=1920:720:flags=neighbor,format=yuv444p,setsar=1,split[a][b];
[a]trim=start_frame=36:end_frame=532,setpts=PTS-STARTPTS[p];
[b]trim=start_frame=532,setpts=PTS-STARTPTS[q];
[2:v][3:v]hstack,format=yuv444p,setsar=1[w];
$sequence,pad=1920:900:0:98:color=0x05191e,
drawbox=x=0:y=94:w=960:h=4:color=0xe9bf78:t=fill,
drawbox=x=960:y=94:w=960:h=4:color=0x66dfce:t=fill,
drawbox=x=958:y=0:w=4:h=900:color=0x163938:t=fill,
drawtext=fontfile=../../dist/bebas.ttf:text='$title1':fontsize=56:fontcolor=0xffdb96:x=35:y=23,
drawtext=fontfile=../../dist/bebas.ttf:text='$title2':fontsize=56:fontcolor=0x83efdc:x=995:y=23,
drawtext=fontfile=../../dist/jost.ttf:text='BioShock 3D':fontsize=33:fontcolor=0xe1dbc5:x=924-tw:y=31,
drawtext=fontfile=../../dist/jost.ttf:text='BioShock 3D':fontsize=33:fontcolor=0xe1dbc5:x=1884-tw:y=31,
drawtext=fontfile=../../dist/jost.ttf:text='$sub1':fontsize=31:fontcolor=0xffe6b4:x=35:y=844,
drawtext=fontfile=../../dist/jost.ttf:text='$sub2':fontsize=31:fontcolor=0x9aeada:x=995:y=844" -map 4:a -c:a aac -b:a 128k -r 60 -pix_fmt yuv420p -c:v libx264 -threads 4 -crf 15 -preset veryfast -movflags +faststart "$dest.mp4"
}
render rate 'Original   /   13 FPS' '60 FPS' 'Perspective correction on    ·    Geometry stabilization on' 'Perspective correction on    ·    Geometry stabilization on' BioShock-13-vs-60-FPS-Bouncer
render old 'v1.3.1   /   13 FPS' 'v1.4.0   /   60 FPS' 'Perspective correction off    ·    Geometry stabilization off' 'Perspective correction on    ·    Geometry stabilization on' BioShock-v1.3.1-vs-v1.4.0-Reel
