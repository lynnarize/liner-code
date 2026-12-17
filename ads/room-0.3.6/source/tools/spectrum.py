# python3 tools/spectrum.py song.mp3 <start s> <length s> out.js
# What the band of dots dances to: for each of the ad's frames (60 a second), how loud the song is in 48 bands
# from the bass to the top, and how hard the kick lands. Each value rises at once and falls away over about a
# third of a second, worked out here so the page can draw any frame on its own. Needs ffmpeg, numpy.
import sys, subprocess, base64, numpy as np
song, start, length, out = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), sys.argv[4]
SR, FPS, N, WIN = 44100, 60, 48, 2048
pad = 1.0
raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', song, '-af', 'atrim=start=%f:duration=%f,asetpts=PTS-STARTPTS' % (start - pad, length + 2 * pad), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
x = np.frombuffer(raw, np.float32)
frames = int(round(length * FPS)); win = np.hanning(WIN); freqs = np.fft.rfftfreq(WIN, 1 / SR)
edges = np.geomspace(42, 15000, N + 1)
power = np.zeros((frames, N)); kick = np.zeros(frames)
for i in range(frames):
    # The window sits a little ahead of the frame, so a hit shows on the frame it sounds on, not after.
    c = int((pad + i / FPS + 0.010) * SR); seg = x[c - WIN // 2:c + WIN // 2]
    mag = np.abs(np.fft.rfft(seg * win)) ** 2
    for k in range(N):
        m = (freqs >= edges[k]) & (freqs < edges[k + 1])
        if not m.any(): m = np.argmin(np.abs(freqs - (edges[k] * edges[k + 1]) ** 0.5))
        power[i, k] = mag[m].mean()
    # The kick, from a short window on the lowest band, where a longer one would smear it.
    s2 = x[c - 512:c + 512]; kick[i] = (np.abs(np.fft.rfft(s2 * np.hanning(1024))[1:4]) ** 2).sum()
db = 10 * np.log10(power + 1e-12)
# Each band against its own quiet and loud across the ad, with a little of the whole song's level left in, so a quiet verse stays lower than the drop.
lo, hi = np.percentile(db, 25, axis=0), np.percentile(db, 99.5, axis=0)
own = (db - lo) / np.maximum(hi - lo, 6)
glo, ghi = np.percentile(db, 30), np.percentile(db, 99.8)
v = np.clip(0.72 * own + 0.28 * (db - glo) / (ghi - glo), 0, 1)
k = 10 * np.log10(kick + 1e-12); k = np.clip((k - np.percentile(k, 60)) / (np.percentile(k, 99.7) - np.percentile(k, 60)), 0, 1)
rise = np.maximum(0, np.diff(k, prepend=k[0])); rise = np.clip(rise / np.percentile(rise, 99.2), 0, 1)
for i in range(1, frames):
    v[i] = np.maximum(v[i], v[i - 1] * 0.905 - 0.006)
    rise[i] = max(rise[i], rise[i - 1] * 0.84 - 0.004)
data = np.concatenate([v, rise[:, None]], axis=1)
b64 = base64.b64encode(np.round(np.clip(data, 0, 1) * 255).astype(np.uint8).tobytes()).decode()
open(out, 'w').write('// The song in 48 bands and the kick, for each frame at 60 a second (tools/spectrum.py). Rows of 49 bytes.\nwindow.SPEC = { fps: %d, bands: %d, frames: %d, data: "%s" };\n' % (FPS, N, frames, b64))
print('frames', frames, 'mean level by quarter:', [round(float(v[int(frames * q / 4):int(frames * (q + 1) / 4)].mean()), 2) for q in range(4)], 'kicks over 0.5:', int((np.diff((rise > 0.5).astype(int)) == 1).sum()))
