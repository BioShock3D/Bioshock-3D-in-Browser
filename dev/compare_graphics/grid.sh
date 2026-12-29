#!/usr/bin/env bash
# Rows toggle geometry stabilization. Columns toggle perspective correction.
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p outputs
work=$(mktemp -d outputs/grid.XXXXXXXX)
trap 'rm -rf "$work"' EXIT
render(){
 local shot=$1 caption=$2 x=$3 y=$4 rate=24 fps=24 duration=6
 if [[ $shot == Landing || $shot == Hall ]]; then rate=25/2; fps=25; duration=11.52; fi
 local inputs=() filters="" mode
 for mode in 0 1 2 3; do
   GEOMETRY=$((mode/2)) PERSPECTIVE=$((mode%2)) node dev/compare_graphics/capture.cjs "$shot" enhanced >"$work/$mode.rgb"
   test "$(wc -c <"$work/$mode.rgb")" -eq $((320*240*2*144))
   inputs+=(-f rawvideo -pix_fmt rgb565le -s 320x240 -framerate "$rate" -i "$work/$mode.rgb")
   filters+="[$mode:v]split[w$mode][z$mode];[z$mode]crop=160:120:$x:$y[d$mode];"
 done
 ffmpeg -v error -y -filter_complex_threads 2 "${inputs[@]}" -filter_complex "
 $filters
 [w0][w1][w2][w3]xstack=inputs=4:layout=0_0|320_0|0_240|320_240,scale=1280:960:flags=neighbor,format=rgb24,fps=$fps[wide];
 [d0][d1][d2][d3]xstack=inputs=4:layout=0_0|160_0|0_120|160_120,scale=1280:960:flags=neighbor,format=rgb24,setpts=2*PTS,fps=$fps[zoom];
 [wide][zoom]concat=n=2:v=1:a=0,split[top][bottom];
 [top]crop=1280:480:0:0,pad=1280:536:0:56:color=0x07191c[a];
 [bottom]crop=1280:480:0:480,pad=1280:536:0:56:color=0x07191c[b];
 [a][b]vstack,pad=1280:1120:0:0:color=0x07191c,
 drawbox=x=639:y=0:w=2:h=1072:color=0xc5a367:t=fill,
 drawtext=fontfile=dist/bebas.ttf:text='BOTH OFF':fontsize=34:fontcolor=0xffe0a0:x=20:y=12,
 drawtext=fontfile=dist/bebas.ttf:text='PERSPECTIVE ONLY':fontsize=34:fontcolor=0xffe0a0:x=660:y=12,
 drawtext=fontfile=dist/bebas.ttf:text='GEOMETRY ONLY':fontsize=34:fontcolor=0x80ecda:x=20:y=548,
 drawtext=fontfile=dist/bebas.ttf:text='BOTH ON':fontsize=34:fontcolor=0x80ecda:x=660:y=548,
 drawtext=fontfile=dist/jost.ttf:text='$caption   /   Enhanced assets':fontsize=24:fontcolor=0xffe0a0:x=20:y=1084,
 drawtext=fontfile=dist/jost.ttf:text='2x detail   /   Half speed':enable='gte(t,$duration)':fontsize=24:fontcolor=0x80ecda:x=w-tw-20:y=1084" \
 -an -pix_fmt yuv420p -c:v libx264 -threads 4 -crf 15 -preset veryfast -movflags +faststart "outputs/Grid-$shot.mp4"
}
render Landing 'Landing   /   Slow pan' 44 28
render Teddy-Bear 'Welcome to Rapture' 44 46
render Turret 'Fontaine arena' 26 71
render Floor 'Fontaine arena   /   Floor' 55 105
render Hall 'Landing   /   Walls and ceiling' 94 24
