---
name: site-video
description: Record an archive / Instagram video of this website being used on a phone — taps, scrolls, the intro, sections opening, a post, the curation page — as a smooth 60 fps, colour-correct MP4. Use when asked to make, re-make or adjust a video, screen recording or walkthrough of the site (영상, 녹화, 아카이빙 영상, 인스타 영상).
---

# Site walkthrough video

Produces a phone-ratio MP4 (default 390 × 720 CSS px → 1170 × 2160, 60 fps,
H.264 High, BT.709) of the site being used with touch. `tools/frame-tool.html`
is a separate browser tool the owner uses afterwards to place the video on an
Instagram canvas (1800 × 2400, background colour/gradient, rounded corners,
shadow) and export it; hand it over if they ask for that step.

## What the owner wants (settled feedback — keep these)

- Mobile only, phone ratio, square corners (they round corners themselves).
  390 × 720 felt right; 390 × 844 felt too tall.
- Length about 30 s (±10 s). Never over a minute.
- Open with a refresh so the intro plays (headline alone mid-screen, rises,
  the rest appears line by line). Do not sit through the rotating phrases.
- Order: intro → about (+, short scroll, close) → events (open, short scroll,
  close) → thoughts → first post, scroll, back → pull past the bottom into the
  curation page → scroll images → open one image large and close it.
- Interaction speed as in the script. After a motion shown for the FIRST time
  (intro, about open/close, events open, post page, curation arrival, image
  zoom) rest 0.5–1 s before the next action. Repeats of a motion already shown
  (opening thoughts, closing events) move straight on.
- The touch circle appears only while a finger is down. A permanent dot reads
  as a mouse cursor.
- It must look smooth. Verify it (below), do not assume.

## Steps

1. Build and serve the site (Jekyll is not preinstalled):
   ```bash
   gem install jekyll kramdown-parser-gfm webrick --no-document
   jekyll build -d "$SCRATCH/site"
   ```
   A background server does not reliably survive between tool calls (and a
   rebuild replaces the folder it serves), so start it in the same command as
   the recording: `(cd "$SCRATCH/site" && python3 -m http.server 4000 >/dev/null 2>&1 &); sleep 1; node …record.js …`
   The curation page needs `api.are.na`, `images.are.na` and
   `d2w9rnfcy7mm78.cloudfront.net` reachable. If images come out broken,
   the environment's network allowlist is missing them (propose adding them
   with the environment tools; do not work around it).
2. Record: `node .claude/skills/site-video/scripts/record.js "$SCRATCH/frames"`
   (several minutes: page time runs 6× slower while recording). Edit the
   Scenario section of `record.js` to change order or pacing; all times there
   are video seconds.
3. Encode: `python3 .claude/skills/site-video/scripts/encode.py "$SCRATCH/frames" "$SCRATCH/vN.mp4"`
4. Check before sending:
   - Contact sheet: grab ~24 frames across the video with ffmpeg and look at
     them, so a failed tap (wrong page, nothing opened) is caught.
   - Smoothness: during a scroll, consecutive output frames should each move
     a little (`mpdecimate` should keep ~50–60 frames per second in motion).
     Repeated identical frames mean stutter.
   - `ffprobe` shows 1170×2160, 60/1, bt709 tags.
5. Send the MP4 with SendUserFile and list what changed from the last version.

## Pitfalls already hit

- Only one section is open at a time and the others are hidden, so close a
  section before tapping the next toggle. A tap on a hidden toggle can land
  on an external link instead.
- Taps are ignored while `html.intro` is set. Wait for the class to go away
  (`introDone()`) before the first tap.
- The screencast only gives device-pixel frames with
  `--force-device-scale-factor`.
- Scrolls driven by CDP touch events update only ~20×/s: use the in-page
  `__swipe` (rAF in slowed page time). Taps via CDP are fine.
- ffmpeg concat demuxer with per-frame durations rounds to 1/25 s: stutter.
  Always use `encode.py`.
- Skipping the explicit BT.709 conversion and tags shifts colours slightly
  between players.
