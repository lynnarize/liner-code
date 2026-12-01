# The 0.2.1 ad's soundtrack, made here so there's nothing to license: a 124 BPM electronic track
# in F minor (Fm, Db, Ab, Eb) with supersaw stabs, a pumping bass, a four-on-the-floor kick,
# risers and impacts on the cuts, and UI sounds on the picture's beats. Under Commit beats the drums
# are pattern.js itself, the same file that lights the grid, so every lit cell is a hit.
#
#   python3 sound.py out.wav
#
# Needs numpy and scipy. Times are in beats, as in ad.html.

import json
import sys
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, fftconvolve, resample_poly, sosfilt

PAT = json.loads(Path(__file__).with_name("pattern.js").read_text().rsplit("window.PATTERN =", 1)[1].strip().rstrip(";"))
SR = 48000
BPM = PAT["bpm"]
BT = 60 / BPM
END = 98
N = int((END * BT + 0.05) * SR)
rng = np.random.default_rng(124)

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


def chord_of(b):
    return int(b // 4) % 4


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
CH = PAT["chords"]
ROOT = PAT["roots"]
DROP = PAT["drop"]


def chord_at(b, b0, c0):
    """The chord a section is on, a bar each from its first chord."""
    return (int((b - b0) // 4) + c0) % 4


def groove(b0, b1, level=1.0, stabs=True, arp=False, hats16=True, c0=0):
    b = b0
    while b < b1 - 1e-6:
        c = chord_at(b, b0, c0)
        K(b, level)
        if int(b - b0) % 2 == 1:
            place(drums, b, clap(level), 0.02)
            place(send, b, clap(0.35 * level))
        place(drums, b + 0.5, hat(True, 0.8 * level), 0.2)
        if hats16:
            for s in (0.25, 0.75):
                place(drums, b + s, hat(False, 0.55 * level), -0.25)
        # The bass on the off-beats, the house way.
        place(synth, b + 0.5, bass(ROOT[c], T(0.42), level))
        if stabs and int(b - b0) % 4 in (0, 2):
            place(synth, b + (0 if int(b - b0) % 4 == 0 else 0.75), stab(CH[c], 0.3, 5200, 0.7 * level))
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


# 0–4: Liner Code. A stab on the icon and on the name, a pluck and a hat on each tool, a riser.
for b in (0, 0.5):
    place(synth, b, stab(CH[0], 0.5, 4200, 1.1))
    place(synth, b, bass(ROOT[0], 0.4))
for i, b in enumerate((2, 2.5, 3, 3.5)):
    place(synth, b, pluck(CH[0][i] + 24, 0.3, 1.8), 0.3 if i % 2 else -0.3)
    place(drums, b, hat(False, 1.0), 0.2)
place(fx, 0, riser(T(4)), gain=0.6)
roll(3, 4, 0.7)

# 4–8: who does what. A kick and a stab on each line, walking the chords, then a roll.
place(fx, 4, impact(0.5))
for i, b in enumerate((4, 5, 6)):
    K(b, 1.0)
    place(synth, b, stab(CH[i], 0.45, 5200, 1.0))
    place(synth, b, bass(ROOT[i], T(0.9)))
place(synth, 7, stab(CH[3], 0.4, 4200, 0.8))
place(synth, 7, bass(ROOT[3], T(0.9)))
place(fx, 6, riser(T(2)), gain=0.9)
roll(7, 8, 0.9)

# 8–12: "Agents, at a small cost." The hit, then the full groove.
place(fx, 8, impact(1.1))
groove(8, 12, 1.0, stabs=True, c0=0)
pads(8, 12, 4800, 1.0, c0=0)

# 12–31.5: Design. The groove lighter, with the arp, so the UI is heard.
place(fx, 12, impact(0.4))
groove(12, 31.5, 0.75, stabs=False, arp=True, c0=1)
pads(12, 31.5, 1800, 0.55, c0=1)
place(fx, 30.25, riser(T(1.6)), gain=0.6)

# 32–36: "Missing a feature?" A stab on each word, a riser and a roll.
for b in (32, 33, 34):
    place(synth, b, stab(CH[0], 0.5, 4200, 1.1))
    place(synth, b, bass(ROOT[0], 0.4, 1.0))
place(fx, 32, riser(T(4)), gain=0.8)
roll(34, 36, 0.9)

# 36–40: "Build it." The hit, the chord held open, a second roll.
place(fx, 36, impact(1.0))
K(36, 1.2)
place(synth, 36, pad(CH[0], T(3.5), 5200, 1.6))
place(synth, 36, bass(ROOT[0], T(3.5), 1.0))
place(fx, 37, riser(T(3)), gain=0.9)
roll(38, 39.75, 1.0)

# 40–44: "Workshop." The groove at full.
place(fx, 40, impact(0.8))
groove(40, 44, 1.0, stabs=True, c0=0)
pads(40, 44, 2400, 0.7, c0=0)

# 44–58: the Workshop build. Lighter again, with the arp.
groove(44, 58, 0.75, stabs=False, arp=True, c0=1)
pads(44, 58, 1800, 0.55, c0=1)

# 58–60: the build to Play. Drums out, a riser, a roll, then half a beat of nothing.
place(synth, 58, pad(CH[3], T(1.75), 3000, 0.8))
place(fx, 58, riser(T(1.9)), gain=1.1)
roll(58, 59.75, 1.1)

# 60–92: Commit beats plays. Its drums are the grid's cells, bar for bar.
place(fx, DROP, impact(1.2))
for bar in range(8):
    b0 = DROP + bar * 4
    pat = PAT["bars"][bar % 4]
    c = bar % 4
    for step in range(16):
        b = b0 + step / 4
        if step in pat["kick"]:
            K(b, 1.1)
        if step in pat["clap"]:
            place(drums, b, clap(1.1), 0.02)
            place(send, b, clap(0.4))
        if step in pat["hat"]:
            place(drums, b, hat(step % 4 == 2, 1.1), 0.2)
        if step in pat["stab"]:
            s = stab(CH[c], 0.32, 7500, 1.0)
            place(synth, b, s)
            place(send, b, s * 0.35)
    # Under it: the bass on every eighth, a pad, and the arp.
    for e in range(8):
        place(synth, b0 + e / 2, bass(ROOT[c] + (12 if e == 7 else 0), T(0.46), 1.0))
    place(synth, b0, pad(CH[c], T(4), 3200, 0.55))
    notes = CH[c] + [CH[c][2] + 12]
    for s in range(16):
        m = notes[(s * 3) % len(notes)] + 24
        place(synth, b0 + s / 4, pluck(m, 0.18, 0.7), 0.35 if s % 2 else -0.35)
    # The montage keeps the beat and adds quiet sixteenth hats under the grid's own.
    if bar >= 4:
        for s in range(16):
            if s not in pat["hat"]:
                place(drums, b0 + s / 4, hat(False, 0.35), -0.3)
for b in (DROP + 16, DROP + 20, DROP + 24, DROP + 28):
    place(fx, b - 0.5, whoosh(T(0.5), 1.2), -0.2)
    place(fx, b, impact(0.45))

# 92–98: the end card. The last hit, the chord ringing out.
place(fx, 92, impact(1.1))
K(92, 1.2)
place(synth, 92, pad(CH[0], T(5.2), 4200, 1.3))
place(synth, 92, bass(ROOT[0], T(3), 1.0))
place(send, 92, pad(CH[0], T(5), 4200, 0.8))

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
    for k, m in enumerate((89, 96)):   # F6, C7
        t = tt(1.4 - k * 0.06)
        f = mtof(m)
        s = (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(2 * np.pi * 2.76 * f * t) * np.exp(-t / 0.2)) * np.exp(-t / 0.5)
        a = int(k * 0.06 * SR)
        out[a : a + len(s)] += s * 0.08 * gain
    return out


def keys(b0, b1, chars):
    for i in range(chars):
        place(ui, b0 + (b1 - b0) * i / chars + rng.uniform(-0.03, 0.03), tick(rng.uniform(0.35, 0.6)), rng.uniform(-0.1, 0.1))


# Design: the ask, the parts as they're drawn, the comment, the sizes, Build it
keys(12.4, 14.6, 37)
place(ui, 14.65, blip(900, 1400))
for b in (16, 16.5, 17, 17.5, 18, 18.25, 18.5, 19):
    place(ui, b, blip(1100, 1500, 0.45), 0.2)
for b in (20, 20.75, 22.75, 25, 26, 27, 28.5):
    mouse(b)
keys(21, 22.4, 28)
place(ui, 24, chime(0.8), 0.1)
for b in (29.5, 30.1, 30.7):
    place(ui, b, blip(1300, 1600, 0.7), 0.15)
place(ui, 31, chime(1.0), 0.1)
place(send, 31, chime(0.5))
place(fx, 11.6, whoosh(T(0.45), 0.9), -0.2)

# Workshop: as the part was timed, from beat W on
W = 28
for b in (16.85, 17.55, 20.6, 27.75, 29.4, 32):
    mouse(b + W)
place(ui, 16.9 + W, whoosh(0.18, 0.5))
keys(18 + W, 20.3 + W, 35)
place(ui, 20.65 + W, blip(900, 1400))
for b in (22, 22.75, 23.5, 24.25):
    place(ui, b + W, blip(1300, 1600, 0.7), 0.15)
place(ui, 25 + W, whoosh(0.3, 0.6))
place(ui, 28 + W, chime(1.2), 0.1)
place(send, 28 + W, chime(0.6))
place(ui, 28.1 + W, blip(700, 1050, 0.7), -0.3)
place(ui, 30 + W, whoosh(0.3, 0.5))
for b in (16, 21, 30):
    place(fx, b + W - 0.4, whoosh(T(0.45), 0.9), -0.2)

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
    for name, a, z in (("intro", 0, 12), ("design", 12, 31), ("workshop", 32, 44), ("build", 44, 58), ("drop", 60, 76), ("montage", 76, 92), ("end", 92, 96)):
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
