#!/usr/bin/env bash
# Both runs use enhanced assets and both geometry options. Only the view rate changes.
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p outputs
work=$(mktemp -d outputs/fps.XXXXXXXX)
trap 'rm -rf "$work"' EXIT
unset CHECK_FPS
render(){
 local level=$1 id=$2 caption=$3 mode
 for mode in original smooth; do
   node dev/compare_graphics/fps.cjs "$level" "$mode" >"$work/$mode.rgb" 2>"$work/$mode.json" || { cat "$work/$mode.json" >&2; exit 1; }
   test "$(wc -c <"$work/$mode.rgb")" -eq $((320*240*2*180))
 done
 node -e 'const [a,b]=process.argv.slice(1).map(p=>JSON.parse(require("fs").readFileSync(p)));
 require("assert").deepStrictEqual(a.trace,b.trace);
 console.log("Changed views per 179 intervals:",a.changes,b.changes)' "$work/original.json" "$work/smooth.json"
 local raw=(-f rawvideo -pix_fmt rgb565le -s 320x240 -framerate 30)
 ffmpeg -v error -y -filter_complex_threads 2 "${raw[@]}" -i "$work/original.rgb" "${raw[@]}" -i "$work/smooth.rgb" \
 -filter_complex "
 [0:v][1:v]hstack,scale=1280:480:flags=neighbor,format=rgb24,split[main][replay];
 [replay]setpts=2*PTS,fps=30[slow];
 [main][slow]concat=n=2:v=1:a=0,pad=1280:592:0:60:color=0x07191c,
 drawbox=x=639:y=0:w=2:h=540:color=0xc5a367:t=fill,
 drawtext=fontfile=dist/bebas.ttf:text='ORIGINAL VIEW    /    13 FPS':fontsize=36:fontcolor=0xffe0a0:x=22:y=13,
 drawtext=fontfile=dist/bebas.ttf:text='SMOOTH VIEW    /    30 FPS':fontsize=36:fontcolor=0x80ecda:x=662:y=13,
 drawtext=fontfile=dist/jost.ttf:text='$caption':fontsize=26:fontcolor=0xffe0a0:x=22:y=552,
 drawtext=fontfile=dist/jost.ttf:text='Real time':enable='lt(t,6)':fontsize=25:fontcolor=0x80ecda:x=w-tw-22:y=552,
 drawtext=fontfile=dist/jost.ttf:text='Half speed replay':enable='gte(t,6)':fontsize=25:fontcolor=0x80ecda:x=w-tw-22:y=552" \
 -an -pix_fmt yuv420p -c:v libx264 -threads 3 -crf 14 -preset veryfast -movflags +faststart "outputs/FPS-$id.mp4"
}
render 0 Part1 'Part 1   /   Welcome to Rapture'
render 7 Part2 'Part 2   /   Fort Frolic'
ffmpeg -v error -y -i outputs/FPS-Part1.mp4 -i outputs/FPS-Part2.mp4 -filter_complex vstack -an \
 -pix_fmt yuv420p -c:v libx264 -threads 3 -crf 15 -preset veryfast -movflags +faststart outputs/FPS-Grid.mp4
