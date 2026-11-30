# The 0.2.2 ad's soundtrack, made here so there's nothing to license: a 128 BPM electronic track
# in A minor (Am, F, C, G). It opens slow while the mark draws and the agents come round it, drops
# on the title, breaks down under the header, the bottom panel and the helpers, drops again for
# Open beside, stops dead before the end card, then lands one last hit. The UI sounds sit on the
# picture's beats.
#
#   python3 sound.py out.wav
#
# Needs numpy and scipy. Times are in beats, as in ad.js.

import sys

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, fftconvolve, resample_poly, sosfilt

SR = 48000
BPM = 128
BT = 60 / BPM
END = 124
N = int((END * BT + 0.05) * SR)
rng = np.random.default_rng(122)

drums = np.zeros((2, N))
synth = np.zeros((2, N))   # pumped by the kick
fx = np.zeros((2, N))
ui = np.zeros((2, N))
send = np.zeros((2, N))
kicks = []


def T(b):
    return b * BT


def mtof(m):
    return 440 * 2 ** ((m - 69) / 12)


def sos(kind, f, order=2):
    return butter(order, f, kind, fs=SR, output="sos")


def lp(x, f, order=2):
    return sosfilt(sos("low", f, order), x)


def hp(x, f, order=2):
    return sosfilt(sos("high", f, order), x)


def bp(x, lo, hi, order=2):
    return sosfilt(sos("band", [lo, hi], order), x)


def place(bus, b, sig, pan=0.0, gain=1.0):
    a = int(T(b) * SR)
    if a >= N or a < 0:
        return
    if sig.ndim == 1:
        l, r = np.cos((pan + 1) * np.pi / 4) * 1.414, np.sin((pan + 1) * np.pi / 4) * 1.414
        sig = np.stack([sig * l, sig * r])
    n = min(sig.shape[1], N - a)
    bus[:, a : a + n] += sig[:, :n] * gain


def tt(dur):
    return np.arange(int(dur * SR)) / SR


def noise(dur):
    return rng.standard_normal(int(dur * SR))


# ---------- Instruments ----------
def kick(gain=1.0):
    t = tt(0.42)
    f = 46 + 150 * np.exp(-t / 0.028)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.2)
    click = hp(noise(0.42), 2500) * np.exp(-t / 0.003) * 0.35
    return np.tanh((body + click) * 1.8) * 0.5 * gain


def clap(gain=1.0):
    t = tt(0.5)
    n = bp(noise(0.5), 900, 5200)
    e = np.zeros_like(t)
    for d in (0.0, 0.009, 0.018):
        e += (t >= d) * np.exp(-np.maximum(t - d, 0) / 0.006)
    e += (t >= 0.027) * np.exp(-np.maximum(t - 0.027, 0) / 0.13) * 0.8
    return n * e * 0.32 * gain


def hat(open_=False, gain=1.0):
    d = 0.22 if open_ else 0.05
    t = tt(d)
    return hp(noise(d), 7800) * np.exp(-t / (0.07 if open_ else 0.012)) * 0.16 * gain


def snare(gain=1.0):
    t = tt(0.3)
    n = bp(noise(0.3), 1200, 8000) * np.exp(-t / 0.07) * 0.32
    tone = np.sin(2 * np.pi * 205 * t) * np.exp(-t / 0.035) * 0.22
    return (n + tone) * gain


OS = 2


def supersaw(notes, dur, cutoff=7000, spread=0.2, voices=7):
    """Detuned saws for each note, made at twice the rate and brought down, panned wide."""
    n = int(dur * SR * OS)
    t = np.arange(n) / (SR * OS)
    out = np.zeros((2, n))
    det = np.linspace(-spread, spread, voices)
    for m in notes:
        f0 = mtof(m)
        for k, d in enumerate(det):
            f = f0 * 2 ** (d / 12)
            s = 2 * np.mod(f * t + rng.random(), 1) - 1
            pan = k / (voices - 1)
            out[0] += s * (1 - pan)
            out[1] += s * pan
    out /= np.sqrt(len(notes) * voices) * 1.6
    out = resample_poly(out, 1, OS, axis=1)
    return lp(out, cutoff)


def stab(chord, dur=0.34, cutoff=6500, gain=1.0):
    s = supersaw(chord, dur, cutoff)
    t = np.arange(s.shape[1]) / SR
    return s * (np.minimum(1, t / 0.004) * np.exp(-t / 0.13)) * 0.55 * gain


def pad(chord, dur, cutoff=2600, gain=1.0):
    s = supersaw(chord, dur + 0.3, cutoff)
    t = np.arange(s.shape[1]) / SR
    e = np.minimum(1, t / 0.03) * np.minimum(1, np.maximum(0, (dur + 0.3 - t)) / 0.3)
    return s * e * 0.32 * gain


def bass(m, dur, gain=1.0):
    t = tt(dur)
    f = mtof(m)
    saw = 2 * np.mod(f * t, 1) - 1
    s = lp(saw, 520, 2) * 0.55 + np.sin(2 * np.pi * f / 2 * t) * 0.6
    e = np.minimum(1, t / 0.006) * np.minimum(1, np.maximum(0, dur - t) / 0.02)
    return np.tanh(s * e * 1.4) * 0.34 * gain


def pluck(m, dur=0.22, gain=1.0):
    t = tt(dur)
    f = mtof(m)
    sq = np.sign(np.sin(2 * np.pi * f * t)) * 0.5 + np.sin(2 * np.pi * 2 * f * t) * 0.3
    return lp(sq, 3800) * np.exp(-t / 0.075) * 0.11 * gain


def riser(dur, gain=1.0):
    t = tt(dur)
    n = noise(dur)
    out = np.zeros_like(n)
    k = 48
    for c in range(k):
        a, z = c * len(t) // k, (c + 1) * len(t) // k
        f = 400 + 7000 * (c / k) ** 2
        out[a:z] = bp(n[a:z], f * 0.7, min(f * 1.4, 20000))
    tone = 2 * np.mod(np.cumsum(180 + 900 * (t / dur) ** 2) / SR, 1) - 1
    e = (t / dur) ** 2
    return (out * 0.22 + lp(tone, 3000) * 0.05) * e * gain


def impact(gain=1.0):
    t = tt(2.4)
    f = 34 + 60 * np.exp(-t / 0.07)
    boom = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.75) * 0.6
    crash = hp(noise(2.4), 3500) * np.exp(-t / 0.9) * 0.16
    thump = lp(noise(2.4), 300) * np.exp(-t / 0.06) * 0.5
    return np.tanh((boom + crash + thump) * 1.3) * gain


def zip_down(dur=0.32):
    t = tt(dur)
    n = noise(dur)
    out = np.zeros_like(n)
    k = 20
    for c in range(k):
        a, z = c * len(t) // k, (c + 1) * len(t) // k
        f = 7000 * (1 - c / k) + 500
        out[a:z] = bp(n[a:z], f * 0.6, min(f * 1.5, 20000))
    return out * np.sin(np.pi * t / dur) * 0.3


def whoosh(dur=0.5, gain=1.0):
    t = tt(dur)
    n = noise(dur)
    out = np.zeros_like(n)
    k = 20
    for c in range(k):
        a, z = c * len(t) // k, (c + 1) * len(t) // k
        f = 600 + 5000 * (c / k)
        out[a:z] = bp(n[a:z], f * 0.6, f * 1.5)
    return out * np.sin(np.pi * t / dur) ** 2 * 0.2 * gain


def roll(b0, b1, gain=1.0):
    """A snare roll that tightens from eighths to thirty-seconds and swells."""
    b = b0
    while b < b1 - 1e-6:
        x = (b - b0) / (b1 - b0)
        place(drums, b, snare(0.25 + 0.75 * x ** 1.5) * gain, 0.05)
        b += 0.5 if x < 0.4 else 0.25 if x < 0.75 else 0.125


def K(b, gain=1.0):
    place(drums, b, kick(gain))
    kicks.append(T(b))


# ---------- Arrangement ----------
CH = [[57, 60, 64, 69], [53, 57, 60, 65], [55, 60, 64, 67], [55, 59, 62, 67]]   # Am, F, C, G
ROOT = [45, 41, 48, 43]


def chord_at(b, b0, c0):
    """The chord a section is on, a bar each from its first chord."""
    return (int((b - b0) // 4) + c0) % 4


def groove(b0, b1, level=1.0, stabs=True, arp=False, hats16=True, kick=True, c0=0):
    b = b0
    while b < b1 - 1e-6:
        c = chord_at(b, b0, c0)
        if kick:
            K(b, level)
        if int(b - b0) % 2 == 1:
            place(drums, b, clap(level * (1 if kick else 0.6)), 0.02)
            place(send, b, clap(0.35 * level))
        place(drums, b + 0.5, hat(True, 0.8 * level), 0.2)
        if hats16:
            for s in (0.25, 0.75):
                place(drums, b + s, hat(False, 0.55 * level), -0.25)
        place(synth, b + 0.5, bass(ROOT[c], T(0.42), level))
        if stabs and int(b - b0) % 4 in (0, 2):
            place(synth, b + (0 if int(b - b0) % 4 == 0 else 0.75), stab(CH[c], 0.3, 5600, 0.7 * level))
        if arp:
            notes = CH[c] + [CH[c][1] + 12]
            for s in range(4):
                m = notes[(int(b * 4) + s) % len(notes)] + 12
                p = pluck(m, gain=level)
                place(synth, b + s * 0.25, p, 0.3 if s % 2 else -0.3)
                place(synth, b + s * 0.25 + 0.75, p * 0.3, -0.3 if s % 2 else 0.3)
        b += 1


def pads(b0, b1, cutoff, gain, c0=0):
    b = b0
    while b < b1 - 1e-6:
        place(synth, b, pad(CH[chord_at(b, b0, c0)], T(min(4, b1 - b)), cutoff, gain))
        b += 4


def swell(chord, dur, cutoff, gain):
    """A pad that comes in slowly, for the opening."""
    s = supersaw(chord, dur + 0.5, cutoff, 0.14)
    t = np.arange(s.shape[1]) / SR
    e = np.minimum(1, t / (dur * 0.6)) ** 1.6 * np.minimum(1, np.maximum(0, dur + 0.5 - t) / 0.5)
    return s * e * 0.3 * gain


def bell(m, gain=1.0, dur=2.4):
    t = tt(dur)
    f = mtof(m)
    s = np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * 2.76 * f * t) * np.exp(-t / 0.25) + 0.15 * np.sin(2 * np.pi * 5.4 * f * t) * np.exp(-t / 0.1)
    return s * np.minimum(1, t / 0.003) * np.exp(-t / 0.8) * 0.09 * gain


def sub(gain=1.0):
    t = tt(0.9)
    return np.sin(2 * np.pi * 44 * t) * np.exp(-t / 0.35) * np.minimum(1, t / 0.01) * 0.5 * gain


# 0–16: the mark draws, the agents come round it. A slow pad, a heartbeat, an arp that opens.
place(synth, 0, swell(CH[0], T(8), 1400, 1.8))
place(synth, 8, swell(CH[1], T(8), 2200, 1.8))
place(send, 0, swell(CH[0], T(8), 1400, 0.7))
for b in (0, 4, 8, 12, 14):
    place(drums, b, sub(0.9 if b < 12 else 1.1))
place(synth, 0.3, bell(81, 1.0), -0.2)
place(synth, 1.3, bell(88, 0.8), 0.2)
place(send, 0.3, bell(81, 0.8))
b = 4.0
while b < 15.75 - 1e-6:
    c = 0 if b < 8 else 1
    notes = CH[c] + [CH[c][2] + 12]
    m = notes[int(b * 2) % len(notes)] + 12
    p = pluck(m, 0.3, 0.5 + 0.9 * (b - 4) / 12)
    place(synth, b, lp(p, 900 + 3600 * (b - 4) / 12), 0.3 if int(b * 2) % 2 else -0.3)
    place(send, b, p * 0.4)
    b += 0.5
place(fx, 4, whoosh(T(1.2), 0.6))
place(fx, 12, riser(T(4)), gain=0.9)
roll(14, 15.75, 0.8)

# 16–44: the title, the icon, the window and its first close-ups. The beat comes in.
place(fx, 16, impact(1.2))
groove(16, 44, 0.95, stabs=True, arp=True, c0=0)
pads(16, 44, 3000, 0.6, c0=0)
place(fx, 18, impact(0.4))
place(fx, 21.6, whoosh(T(0.5), 0.8))
place(fx, 22, impact(0.5))
place(fx, 23.6, whoosh(T(0.5), 0.7))
place(fx, 36, impact(0.35))

# 44–58: the header, the bottom panel, the helpers. The kick drops out; the UI is heard.
groove(44, 58, 0.7, stabs=False, arp=True, kick=False, c0=0)
pads(44, 58, 1800, 0.65, c0=0)
for b in range(44, 58, 4):
    place(drums, b, sub(0.7))

# 58–60: the build back. A riser, a roll, then a quarter beat of nothing.
place(fx, 58, riser(T(1.9)), gain=1.1)
roll(58, 59.75, 1.1)

# 60–96: Open beside, plan limits, Changes, the update. The second drop, at full.
place(fx, 60, impact(1.2))
groove(60, 96, 1.05, stabs=True, arp=True, c0=0)
pads(60, 96, 3600, 0.6, c0=0)
for b in (66, 72, 80, 88):
    place(fx, b - 0.4, whoosh(T(0.4), 0.6), -0.2)

# 96–111: everything from 0.2. The groove keeps on; a riser to the stop.
place(fx, 96.2, impact(0.6))
groove(96, 111, 1.05, stabs=True, arp=True, c0=0)
pads(96, 111, 4200, 0.65, c0=0)
for i in range(10):
    place(fx, 99 + i * 0.25, whoosh(T(0.25), 0.4), -0.4 + 0.08 * i)
place(fx, 107.5, riser(T(3.5)), gain=1.1)
roll(109.5, 111, 1.0)

# 111–112: a beat of nothing. 112: the mark draws, the last hit, the chord ringing out.
place(fx, 112, impact(1.2))
K(112, 1.2)
place(synth, 112, pad(CH[0], T(8), 4200, 1.3))
place(synth, 112, bass(ROOT[0], T(4), 1.0))
place(send, 112, pad(CH[0], T(8), 4200, 0.8))
place(synth, 114, stab(CH[0], 0.6, 6000, 0.8))
place(fx, 114, impact(0.4))
for k, m in enumerate((69, 72, 76, 81)):
    place(synth, 115.4 + k * 0.25, bell(m + 12, 0.7), -0.3 + 0.2 * k)
    place(send, 115.4 + k * 0.25, bell(m + 12, 0.6))

# ---------- UI sounds, on the picture's beats ----------
def tick(gain=1.0):
    t = tt(0.03)
    return bp(noise(0.03), 2200, 9000) * np.exp(-t / 0.004) * 0.22 * gain


def mouse(b):
    place(ui, b, tick(1.0), 0.1)
    place(ui, b + 0.12, tick(0.6), 0.1)


def blip(lo, hi, gain=1.0):
    t = tt(0.15)
    f = lo + (hi - lo) * np.minimum(1, t / 0.05)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.05) * 0.12 * gain


def chime(gain=1.0):
    out = np.zeros(int(1.4 * SR))
    for k, m in enumerate((88, 95)):   # E6, B6
        t = tt(1.4 - k * 0.06)
        f = mtof(m)
        s = (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(2 * np.pi * 2.76 * f * t) * np.exp(-t / 0.2)) * np.exp(-t / 0.5)
        a = int(k * 0.06 * SR)
        out[a : a + len(s)] += s * 0.08 * gain
    return out


for b in (40, 48.4, 64.2, 65.3, 73.6, 81.9, 85.5):
    mouse(b)
    place(ui, b, whoosh(0.2, 0.35))
for b in (64.3, 73.7, 85.65):
    place(ui, b, blip(800, 1250, 0.8), 0.1)
for b, d in ((48.6, 0.35), (52.2, 0.3), (82, 0.3)):
    place(ui, b, whoosh(d, 0.7), 0.25)
for k in range(4):
    place(ui, 73.9 + k * 0.15, blip(900 + 120 * k, 1300 + 120 * k, 0.5), 0.15)
place(ui, 91.5, blip(1100, 900, 0.8))
place(ui, 93.5, chime(1.1), 0.1)
place(send, 93.5, chime(0.5))
place(ui, 65.7, whoosh(0.3, 0.6), -0.2)

# ---------- Mix ----------
# The kick pumps the synths: they duck on each hit and swell back.
tt_all = np.arange(N) / SR
duck = np.ones(N)
for k in sorted(kicks):
    a = int(k * SR)
    z = min(N, a + int(0.32 * SR))
    x = (np.arange(z - a)) / SR
    duck[a:z] = np.minimum(duck[a:z], 1 - 0.72 * np.exp(-x / 0.07))
synth *= duck

ir_len = int(2.0 * SR)
ti = np.arange(ir_len) / SR
ir = np.stack([lp(rng.standard_normal(ir_len), 7000) * np.exp(-ti / 0.4) for _ in range(2)])
ir[:, : int(0.01 * SR)] = 0
ir /= np.sqrt((ir ** 2).sum(axis=1, keepdims=True))
wet = np.stack([fftconvolve(send[c] + synth[c] * 0.12, ir[c])[:N] for c in range(2)]) * 0.3

mix = drums * 1.0 + synth * 0.9 + fx * 0.8 + ui * 1.25 + wet
mix = hp(mix, 30)
if "--levels" in sys.argv:
    for name, a, z in (("intro", 0, 16), ("first", 16, 44), ("breakdown", 44, 58), ("second", 60, 96), ("recap", 96, 111), ("end", 112, 120)):
        seg = lambda x: x[:, int(T(a) * SR) : int(T(z) * SR)]
        rms = lambda x: 20 * np.log10(np.sqrt((seg(x) ** 2).mean()) + 1e-9)
        print(f"{name:8} drums {rms(drums):6.1f}  synth {rms(synth):6.1f}  fx {rms(fx):6.1f}  ui {rms(ui):6.1f}")
# Glue: a soft clip, then the level.
peak = np.percentile(np.abs(mix), 99.9)
mix = np.tanh(mix / peak * 1.25) / np.tanh(1.25)
fade = np.ones(N)
fade[-int(1.2 * SR) :] = np.linspace(1, 0, int(1.2 * SR)) ** 1.5
mix *= fade * 0.9

wavfile.write(sys.argv[1], SR, (np.clip(mix, -1, 1).T * 32767).astype(np.int16))
print(sys.argv[1], f"{N / SR:.2f}s")
