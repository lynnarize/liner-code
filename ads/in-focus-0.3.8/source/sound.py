# python3 sound.py   writes song.wav: the film's own sound, made here so there is nothing to license.
#
# A low drone, a pad that moves through four chords, and a slow pulse of two soft ticks (70 beats a minute). The shots
# of the film change on these beats (cut.js has the same BEAT and the same list of cuts), and the pulse thins out for
# the last shot and stops for the name. It is quiet on purpose: it sits far behind the pictures.
import numpy as np, wave, subprocess, os, re
from scipy.signal import fftconvolve, butter, sosfilt

SR = 48000
BEAT = 60 / 70
BEATS = 62
CUTS = [6, 13, 20, 28, 35, 42, 52]   # the beats the shots change on; the pulse starts at the first and the name comes at the last
N = int(BEATS * BEAT * SR)
t = np.arange(N) / SR
rng = np.random.default_rng(7)

def env(a, b, up, down):
    """1 between a and b (seconds), rising over `up` before a and falling over `down` after b."""
    e = np.clip((t - (a - up)) / max(up, 1e-6), 0, 1) * np.clip(((b + down) - t) / max(down, 1e-6), 0, 1)
    return e * e * (3 - 2 * e)

def lfo(rate, depth, phase=0.0):
    return 1 - depth * (0.5 + 0.5 * np.sin(2 * np.pi * rate * t + phase))

def band(x, lo, hi, order=2):
    return sosfilt(butter(order, [lo, hi], btype='band', fs=SR, output='sos'), x)

def low(x, f, order=2):
    return sosfilt(butter(order, f, btype='low', fs=SR, output='sos'), x)

def pan(x, p):
    """p from -1 (left) to 1 (right), equal power."""
    a = (p + 1) * np.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)])

mix = np.zeros((2, N))

# The drone: A and the E above it, a few harmonics each, breathing slowly.
for f0, g in ((55.0, 1.0), (82.41, 0.55), (110.0, 0.3)):
    for h in range(1, 7):
        amp = g / h ** 1.6 * lfo(0.031 * h + 0.017, 0.5, h * 1.3)
        for det, p in ((-0.11, -0.5), (0.13, 0.5)):
            mix += pan(amp * np.sin(2 * np.pi * (f0 * h + det) * t + h), p) * 0.16
mix *= env(4.6, (CUTS[-1] + 6.5) * BEAT, 4.5, 2.5)

# The pad: four chords, each held between cuts and melted into the next.
A3, C4, E4, G4, B4, F3, D4, G3, E3 = 220.0, 261.63, 329.63, 392.0, 493.88, 174.61, 293.66, 196.0, 164.81
CHORDS = [
    (0, 13, (A3, C4, E4, B4)),
    (13, 28, (F3, A3, C4, E4, G4)),
    (28, 42, (G3, B4 / 2, D4, E4, A3 * 2)),
    (42, 52, (A3, C4, E4, G4)),
    (52, 62, (A3, E4, A3 * 2, B4, E4 * 2)),
]
pad = np.zeros((2, N))
for a, b, notes in CHORDS:
    e = env(a * BEAT + 0.6, b * BEAT - 0.6, 2.4, 2.8)
    for i, f in enumerate(notes):
        for j, det in enumerate((-0.35, 0.0, 0.41)):
            ph = rng.uniform(0, 6.28)
            wob = lfo(rng.uniform(0.05, 0.13), 0.75, ph)
            v = np.sin(2 * np.pi * (f + det) * t + ph) + 0.22 * np.sin(2 * np.pi * (2 * f + det * 2) * t + ph * 2)
            pad += pan(v * wob * e, (i / max(1, len(notes) - 1) - 0.5) * 1.3 + (j - 1) * 0.2) * 0.02
pad *= np.clip((t - 2.0) / 5.0, 0, 1)
mix += pad

# The pulse: two soft ticks and a low breath under the first, from the first cut to the name; half as often for the last shot.
def tick(at, gain, p, bright=1.0):
    n = int(0.09 * SR); i = int(at * SR)
    if i + n >= N: return
    x = rng.standard_normal(n) * np.exp(-np.arange(n) / (0.0065 * SR))
    x = band(x, 1800, 5200 * bright)
    mix[:, i:i + n] += pan(x, p) * gain

def thump(at, gain):
    n = int(0.42 * SR); i = int(at * SR)
    if i + n >= N: return
    k = np.arange(n) / SR
    f = 46 + 26 * np.exp(-k / 0.05)
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-k / 0.13) * np.clip(k / 0.004, 0, 1)
    mix[:, i:i + n] += x * gain

for b in range(CUTS[0], CUTS[-1]):
    late = b >= CUTS[-2]
    if late and (b - CUTS[-2]) % 2: continue
    g = 0.5 if late else 1.0
    tick(b * BEAT, 0.34 * g, -0.25); tick(b * BEAT + 0.215, 0.2 * g, 0.3, 0.8)
    thump(b * BEAT, 0.5 * g)

# A breath of air into each cut, and a soft bloom on it.
def swell(at, gain, length=1.6):
    n = int(length * SR); i = int((at - length) * SR)
    if i < 0: return
    k = np.arange(n) / n
    x = low(rng.standard_normal(n), 900) * k ** 3
    mix[:, i:i + n] += np.stack([x, np.roll(x, 211)]) * gain

for c in CUTS: swell(c * BEAT, 0.05 if c != CUTS[-1] else 0.11, 1.5 if c != CUTS[-1] else 2.6)

# The name: one open chord struck softly, like a bell far off.
at = CUTS[-1] * BEAT
for f, g in ((110.0, 0.5), (220.0, 0.42), (329.63, 0.3), (440.0, 0.24), (659.26, 0.12), (987.77, 0.06)):
    k = np.clip(t - at, 0, None)
    x = np.sin(2 * np.pi * f * k) * np.exp(-k / (2.6 * (220 / f) ** 0.35)) * (t >= at) * np.clip(k / 0.012, 0, 1)
    mix += pan(x, rng.uniform(-0.4, 0.4)) * g * 0.22

# A room: everything rings on a little, wider than it was played.
ir_n = int(3.2 * SR); k = np.arange(ir_n) / SR
ir = np.stack([rng.standard_normal(ir_n), rng.standard_normal(ir_n)]) * np.exp(-k / 0.85) * np.clip(k / 0.012, 0, 1)
ir = np.stack([low(ir[0], 5200), low(ir[1], 5200)])
wet = np.stack([fftconvolve(mix[c], ir[c])[:N] for c in range(2)])
wet /= np.abs(wet).max() / np.abs(mix).max()
out = mix * 0.78 + wet * 0.5
out *= np.clip(t / 0.6, 0, 1) * np.clip((N / SR - t) / 2.2, 0, 1)

def write(path, x):
    w = wave.open(path, 'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((np.clip(x.T, -1, 1) * 32767).astype('<i2').tobytes()); w.close()

# One fixed gain to the loudness wanted (measured by ffmpeg's EBU R128 meter), never a compressor.
here = os.path.dirname(os.path.abspath(__file__)); path = os.path.join(here, 'song.wav')
TARGET = -27.0
out = out / np.abs(out).max() * 0.5
write(path, out)
r = subprocess.run(['ffmpeg', '-hide_banner', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr
i = float(re.findall(r'I:\s+(-?[\d.]+) LUFS', r)[-1])
out *= 10 ** ((TARGET - i) / 20)
write(path, out)
print('song.wav %.2f s, was %.1f LUFS, now %.1f; peak %.3f' % (N / SR, i, TARGET, np.abs(out).max()))
