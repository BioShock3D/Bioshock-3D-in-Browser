# Big Daddy combat comparisons

Run `bash dev/combat-comparison/compare.sh` from the repository root.
Use Node 22+, ImageMagick with `convert`, Python 3 with NumPy, and FFmpeg
with drawtext, libx264, MP3 decoding and AAC encoding. Allow 1 GB of
temporary storage. The script uses the local dist assets and fonts.

Both MP4s and the intermediate files go to `outputs/comparison/`.
Running the command again replaces them. Append `encode` to reuse the
existing captures and wheel stills. The three capture logs record
camera and actor samples. Check them first if the comparison fails.

| Video | Left | Right |
| --- | --- | --- |
| 13 vs 60 FPS | Original with both graphics corrections | 60 FPS with both corrections |
| v1.3.1 vs v1.4.0 | Original with both corrections disabled | 60 FPS with both corrections |

The version labels represent settings on the current engine. All runs
use the enhanced models and textures. Each video has 1,302 frames at
60 FPS (21.7 seconds), with one shared mono effects track.

## What to watch

- Around 2–4 seconds, the Little Sister runs behind the Bouncer.
- Around 4–7 seconds, compare the edges of the fallen Bouncer's helmet,
  tank and the floor tiles as the player approaches and backs away.
- At 8.27 seconds the weapon wheel appears once for 0.7 seconds.
- Around 16–20 seconds, watch the live Bouncer and floor during
  two runs toward him and the retreats.

## How it works

`fight.cjs` runs the seeded Bouncer encounter with the normal worker
inputs. It keeps auto-lock off and calculates relative look input from
the two Bouncer positions. The 60 FPS pass saves guest memory and the
random seed before each intermediate draw and restores them before the
full input step. This isolates the capture from render side effects.
The script compares sampled motion, health, gear and audio events across
all three runs before encoding.

`dial.cjs` uses the same wheel renderer as the banner. `mix.py` follows
recorded combat cues and adds timed footsteps, weapon sounds, Bouncer
effects and any shotgun blasts dropped by the single-channel player.
The mix uses local sound effects only.
