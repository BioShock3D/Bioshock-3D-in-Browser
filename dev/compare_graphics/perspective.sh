#!/usr/bin/env bash
# Pass "geometry" to compare perspective alone with both options.
case "${1:-perspective}" in
 perspective) prefix=Perspective; before='ORIGINAL MAPPING'; after='PERSPECTIVE CORRECTION';;
 geometry) prefix=Geometry; before='PERSPECTIVE ONLY'; after='PERSPECTIVE + STABILIZATION';;
 *) echo 'Usage: perspective.sh [perspective|geometry]' >&2; exit 2;;
esac
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p outputs
work=$(mktemp -d outputs/perspective.XXXXXXXX)
trap 'rm -rf "$work"' EXIT
render(){
 local shot=$1 caption=$2 left=$3 top=$4
 for mode in 0 1; do
   local correction=$mode geometry=0
   if [[ $prefix == Geometry ]]; then correction=1; geometry=$mode; fi
   GEOMETRY=$geometry PERSPECTIVE=$correction node dev/compare_graphics/capture.cjs "$shot" enhanced >"$work/$mode.rgb"
   test "$(wc -c <"$work/$mode.rgb")" -eq $((320*240*2*144))
 done
 local rate=24 duration=6 fps=24
 if [[ $shot == Landing ]]; then rate=25/2; duration=11.52; fps=25; fi
 local raw=(-f rawvideo -pix_fmt rgb565le -s 320x240 -framerate "$rate")
 ffmpeg -v error -y -filter_complex_threads 2 "${raw[@]}" -i "$work/0.rgb" "${raw[@]}" -i "$work/1.rgb" \
 -filter_complex "
 [0:v]split[a][b];[1:v]split[c][d];
 [a][c]hstack,scale=1280:480:flags=neighbor,format=rgb24,fps=$fps[wide];
 [b]crop=160:120:$left:$top[e];[d]crop=160:120:$left:$top[f];
 [e][f]hstack,scale=1280:480:flags=neighbor,format=rgb24,setpts=2*PTS,fps=$fps[zoom];
 [wide][zoom]concat=n=2:v=1:a=0,pad=1280:600:0:68:color=0x07191c,
 drawbox=x=639:y=0:w=2:h=548:color=0xc5a367:t=fill,
 drawtext=fontfile=dist/bebas.ttf:text='$before':fontsize=38:fontcolor=0xffe0a0:x=24:y=17,
 drawtext=fontfile=dist/bebas.ttf:text='$after':fontsize=38:fontcolor=0x80ecda:x=664:y=17,
 drawtext=fontfile=dist/jost.ttf:text='$caption   /   Enhanced assets on both sides':fontsize=24:fontcolor=0xffe0a0:x=24:y=562,
 drawtext=fontfile=dist/jost.ttf:text='2x detail   /   Half speed':enable='gte(t,$duration)':fontsize=24:fontcolor=0x80ecda:x=w-tw-24:y=562" \
 -an -pix_fmt yuv420p -c:v libx264 -threads 3 -crf 14 -preset veryfast -movflags +faststart "outputs/$prefix-$shot.mp4"
}
if [[ $prefix == Geometry ]]; then render Landing 'Landing   /   Slow pan' 44 28; fi
render Teddy-Bear 'Welcome to Rapture' 44 46
render Turret 'Fontaine arena' 26 71
