#!/usr/bin/env bash
# Run the combat-comparison script first for the reference frames and audio.
set -euo pipefail
cd "$(dirname "$0")/../.."
root=$PWD
mkdir -p outputs/detail
cd outputs/detail
ref=../comparison
if [[ ! -f $ref/version.wav ]]; then
 echo 'Run bash dev/combat-comparison/compare.sh first.' >&2
 exit 1
fi
if [[ ${1:-} != encode ]]; then
 for s in 1 3; do
  export RENDER_SCALE=$s BILINEAR=1
  for shot in Landing Teddy-Bear; do
   node "$root/dev/compare_graphics/capture.cjs" "$shot" enhanced new >"$shot-$s.raw"
  done
  mkdir -p "run$s"
  (cd "run$s"; DETAIL_SHOT=1 node "$root/dev/combat-comparison/fight.cjs" new 2>run.log)
  # Drop the first 0.6 seconds, including the transition from the native menu.
  tail -c $((240*s*s*153600)) "run$s/new.raw" >"Bouncer-$s.raw"
 done
fi
cmp run1/run.log run3/run.log
dd if="$ref/new.raw" of=Bouncer-0.raw bs=153600 skip=36 count=240 2>/dev/null
cat "$ref/Landing-new.raw" "$ref/Teddy-Bear-new.raw" Bouncer-0.raw >nearest.raw
for s in 1 3; do
 cat "Landing-$s.raw" "Teddy-Bear-$s.raw" "Bouncer-$s.raw" >"filtered-$s.raw"
 test "$(wc -c <"filtered-$s.raw")" -eq $((720*s*s*153600))
done
test "$(wc -c <nearest.raw)" -eq $((720*153600))
render(){
 local name=$1 a=$2 b=$3 size=$4 left=$5 right=$6 caption=$7
 local raw=(-f rawvideo -pix_fmt rgb565le -r 60)
 ffmpeg -v error -y -filter_complex_threads 3 "${raw[@]}" -s 320x240 -i "$a.raw" "${raw[@]}" -s "$size" -i "$b.raw" -i "$ref/version.wav" -filter_complex "
 [0:v]scale=960:720:flags=neighbor,format=rgb24[l];
 [1:v]scale=960:720:flags=neighbor,format=rgb24[r];
 [l][r]hstack,pad=1920:900:0:96:color=0x04191e,
 drawbox=x=0:y=92:w=960:h=4:color=0xe7bb71:t=fill,
 drawbox=x=960:y=92:w=960:h=4:color=0x62decf:t=fill,
 drawbox=x=959:y=0:w=2:h=816:color=0x173638:t=fill,
 drawtext=fontfile=../../dist/bebas.ttf:text='$left':fontsize=54:fontcolor=0xffdc99:x=32:y=21,
 drawtext=fontfile=../../dist/bebas.ttf:text='$right':fontsize=54:fontcolor=0x87efda:x=992:y=21,
 drawtext=fontfile=../../dist/jost.ttf:text='$caption':fontsize=32:fontcolor=0xf6e8c8:x=32:y=842,
 drawtext=fontfile=../../dist/bebas.ttf:text='BioShock 3D':fontsize=40:fontcolor=0xffdc99:x=w-tw-32:y=836,
 split=3[v][bear][fight];[bear]select=eq(n\\,391)[b];[fight]select=eq(n\\,564)[f]" \
 -map '[v]' -map 2:a -t 12 -af 'afade=t=out:st=11.75:d=0.25' -c:a aac -b:a 128k -pix_fmt yuv420p -c:v libx264 -threads 4 -preset veryfast -crf 14 -movflags +faststart "$name.mp4" \
 -map '[b]' -frames:v 1 -update 1 "$name-Teddy.png" -map '[f]' -frames:v 1 -update 1 "$name-Bouncer.png"
}
render BioShock-Filtering nearest filtered-1 320x240 'Nearest neighbor' 'Bilinear filtering' 'Both sides at 320 × 240   /   60 FPS'
render BioShock-Resolution filtered-1 filtered-3 960x720 '1x   /   320 x 240' '3x   /   960 x 720' 'Bilinear filtering on both sides   /   Native HUD   /   60 FPS'
