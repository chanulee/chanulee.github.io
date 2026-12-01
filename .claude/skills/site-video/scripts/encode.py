"""Turns record.js frames into a 60 fps H.264 MP4 with correct BT.709 colour.

    python3 encode.py <frames-dir> <out.mp4> [fps]

Do NOT feed the frames to ffmpeg's concat demuxer with per-frame durations:
image inputs get a 1/25 s timebase there, so a "60 fps" file ends up with only
~25 distinct frames per second (visible stutter). Instead, for every 1/fps of
video time, the frame on screen at that moment is picked here and linked into a
plain numbered sequence.

Colour: the JPEGs are full-range BT.601 YCbCr. Going through rgb24 first and then
to BT.709 video range with accurate rounding keeps colours within ±1 (the site's
#cde3ff comes out as 206,226,255). The file is tagged bt709 so players decode it
the same way.
"""
import bisect
import json
import os
import shutil
import subprocess
import sys

d, out = sys.argv[1], sys.argv[2]
fps = int(sys.argv[3]) if len(sys.argv) > 3 else 60

frames = json.load(open(os.path.join(d, 'list.json')))
ts = [t - frames[0][1] for _, t in frames]
seq = d.rstrip('/') + '_seq'
shutil.rmtree(seq, ignore_errors=True)
os.makedirs(seq)
n = int(ts[-1] * fps) + 1
for k in range(n):
    i = max(0, bisect.bisect_right(ts, k / fps) - 1)
    os.symlink(os.path.abspath(frames[i][0]), os.path.join(seq, f'{k:06d}.jpg'))

subprocess.run([
    'ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(fps), '-i', os.path.join(seq, '%06d.jpg'),
    '-vf', 'format=rgb24,scale=out_range=tv:out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-profile:v', 'high',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-movflags', '+faststart', out,
], check=True)
print(f'{out}: {n} frames, {n / fps:.1f} s')
