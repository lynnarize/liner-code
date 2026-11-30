# The ad's soundtrack, made here so there's nothing to license: a soft pad, plucks, light drums,
# a riser into Creator mode, and UI sounds on the beats of ad.html (typing, clicks, sends, chimes).
#
#   python3 sound.py out.wav [--cut creator]
#
# --cut creator makes the sound for Creator mode alone (ad.html?cut=creator): it starts at
# 37.35 s, with a low hit on its first frame instead of the riser.
#
# Needs numpy and scipy. Times below follow ad.html's timeline; change them together.

import sys
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve
from scipy.io import wavfile

SR = 48000
DUR = 61.5
N = int(SR * DUR)
rng = np.random.default_rng(7)
BPM = 96
BEAT = 60 / BPM
CUT = 37.35 if "--cut" in sys.argv and sys.argv[sys.argv.index("--cut") + 1] == "creator" else 0.0


def mtof(m):
    return 440 * 2 ** ((m - 69) / 12)


def seg(t0, length):
    a = int(t0 * SR)
    return a, np.arange(int(length * SR)) / SR


def add(bus, t0, sig, pan=0.0):
    a = int(t0 * SR)
    if a >= N:
        return
    sig = sig[: N - a]
    l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    bus[0, a : a + len(sig)] += sig * l * 1.414
    bus[1, a : a + len(sig)] += sig * r * 1.414


def lp(x, f, order=2):
    return sosfilt(butter(order, f, "low", fs=SR, output="sos"), x)


def hp(x, f, order=2):
    return sosfilt(butter(order, f, "high", fs=SR, output="sos"), x)


def bp(x, lo, hi, order=2):
    return sosfilt(butter(order, [lo, hi], "band", fs=SR, output="sos"), x)


def env_ar(n, attack, release):
    e = np.ones(n)
    a, r = int(attack * SR), int(release * SR)
    if a:
        e[:a] = np.linspace(0, 1, a)
    if r:
        e[-r:] *= np.linspace(1, 0, r)
    return e


music = np.zeros((2, N))
verb_send = np.zeros((2, N))
sfx = np.zeros((2, N))

# ---------- Harmony: Fmaj9, Am7, Dm9, Bbmaj9, two bars each; Fmaj9 again for the end card ----------
CHORDS = [
    ([53, 57, 60, 64, 67], 41),  # Fmaj9
    ([57, 60, 64, 67, 71], 45),  # Am7(9)
    ([50, 53, 57, 60, 64], 38),  # Dm9
    ([46, 50, 53, 57, 60], 34),  # Bbmaj9
]
CH = 5.0  # seconds a chord lasts
END = 57.2


def chord_at(t):
    if t >= END:
        return CHORDS[0]
    return CHORDS[int(t // CH) % 4]


def section(t):
    if t < 12.3:
        return "intro"
    if t < 33.0:
        return "auto"
    if t < 37.0:
        return "build"
    if t < 40.5:
        return "stack"
    if t < 57.0:
        return "creator"
    return "end"


# ---------- Pad: warm additive voices, crossfading chord to chord ----------
starts = [i * CH for i in range(int(END // CH) + 1)] + [END]
starts = sorted(set(s for s in starts if s < DUR))
for i, s in enumerate(starts):
    e = starts[i + 1] if i + 1 < len(starts) else DUR
    length = (e - s) + 1.4
    notes, _ = chord_at(s + 0.01)
    a, t = seg(s, length)
    sig = np.zeros_like(t)
    for k, m in enumerate(notes):
        f = mtof(m)
        for d in (-0.06, 0.0, 0.07):  # detune in semitones
            ff = f * 2 ** (d / 12)
            ph = rng.uniform(0, 2 * np.pi)
            for h, amp in ((1, 1.0), (2, 0.32), (3, 0.12), (4, 0.05)):
                sig += amp * np.sin(2 * np.pi * ff * h * t + ph * h)
    sig *= env_ar(len(t), 0.9 if s > 0 else 2.5, 1.4) * 0.016
    sig *= 1 + 0.08 * np.sin(2 * np.pi * 0.23 * t)
    sig = lp(sig, 2600)
    add(music, s, sig, pan=-0.15 if i % 2 else 0.15)
    add(verb_send, s, sig * 0.5)

# The pad swells a little in the product scenes and the end card.
tt = np.arange(N) / SR
pad_gain = np.interp(tt, [0, 12, 13, 33, 34, 37, 38.8, 40.5, 57, 58, DUR - 2.2, DUR], [1.4, 1.4, 0.8, 0.8, 1.1, 1.2, 1.3, 0.85, 0.85, 1.2, 1.2, 0.0])
music *= pad_gain
verb_send *= pad_gain

# ---------- Bass: soft sine on the root, on each bar in the product scenes ----------
def bass_note(t0, m, length):
    a, t = seg(t0, length)
    f = mtof(m)
    sig = np.sin(2 * np.pi * f * t) + 0.18 * np.sin(2 * np.pi * 2 * f * t)
    sig *= np.minimum(1, t / 0.02) * np.exp(-t / 1.4) * 0.085
    return sig


bar = 4 * BEAT
t = 0.0
while t < DUR:
    sec = section(t)
    if sec in ("auto", "creator", "build"):
        _, root = chord_at(t + 0.01)
        add(music, t, bass_note(t, root, 2.2))
        if sec != "build":
            add(music, t + 2.5 * BEAT, bass_note(t + 2.5 * BEAT, root + 12, 0.9) * 0.55)
    t += bar


# ---------- Plucks: chord tones, quarters in the intro, eighths in the product scenes ----------
def pluck(m, length=0.9, bright=1.0):
    a, t = seg(0, length)
    f = mtof(m)
    sig = np.sin(2 * np.pi * f * t) + 0.35 * bright * np.sin(2 * np.pi * 2 * f * t) + 0.12 * bright * np.sin(2 * np.pi * 3 * f * t)
    sig *= np.minimum(1, t / 0.004) * np.exp(-t / 0.28)
    return sig * 0.05


step = 0
t = 1.25
pattern = [0, 2, 4, 3, 1, 4, 2, 3]
while t < DUR - 3.2:
    sec = section(t)
    div = BEAT if sec in ("intro", "build", "stack") else BEAT / 2
    if sec == "stack" and t < 38.8:
        t += div
        continue
    notes, _ = chord_at(t + 0.01)
    m = notes[pattern[step % 8]] + 12
    vel = 0.85 if step % 2 == 0 else 0.6
    if sec == "intro":
        vel *= 0.8
    s = pluck(m) * vel
    pan = 0.35 if step % 2 else -0.35
    add(music, t, s, pan)
    add(verb_send, t, s * 0.9, pan)
    # A soft echo, three sixteenths later, on the other side.
    add(music, t + 0.75 * BEAT, s * 0.32, -pan)
    step += 1
    t += div


# ---------- Drums: a soft kick and hats in the product scenes, a snare in Creator mode ----------
def kick():
    a, t = seg(0, 0.4)
    f = 45 + 75 * np.exp(-t / 0.035)
    ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph) * np.exp(-t / 0.15) * 0.19


def hat(open_=False):
    a, t = seg(0, 0.18 if open_ else 0.05)
    n = hp(rng.standard_normal(len(t)), 7500)
    return n * np.exp(-t / (0.06 if open_ else 0.014)) * 0.05


def snare():
    a, t = seg(0, 0.35)
    n = bp(rng.standard_normal(len(t)), 1200, 7000) * np.exp(-t / 0.09) * 0.11
    tone = np.sin(2 * np.pi * 190 * t) * np.exp(-t / 0.05) * 0.07
    return n + tone


t = 0.0
b = 0
while t < DUR:
    sec = section(t)
    if sec in ("auto", "creator"):
        fade_in = 0.6 if (sec == "auto" and t < 14.8) or (sec == "creator" and t < 42.9) else 1.0
        if b % 2 == 0:
            add(music, t, kick() * fade_in)
        if sec == "creator" and b % 2 == 1:
            s = snare() * fade_in
            add(music, t, s, 0.05)
            add(verb_send, t, s * 0.6)
        add(music, t + BEAT / 2, hat(b % 4 == 3) * fade_in, 0.25)
        add(music, t + BEAT * 0.75, hat() * 0.45 * fade_in, -0.2)
    t += BEAT
    b += 1


# ---------- Riser into Creator mode, the boom as it settles, a bell chord on the end card ----------
def riser(t0, length):
    a, t = seg(t0, length)
    n = rng.standard_normal(len(t))
    out = np.zeros_like(n)
    chunks = 40
    for c in range(chunks):
        lo, hi = c * len(t) // chunks, (c + 1) * len(t) // chunks
        f = 300 + 5000 * (c / chunks) ** 2
        out[lo:hi] = bp(n[lo:hi], f * 0.7, min(f * 1.4, 20000))
    sweep = np.sin(2 * np.pi * np.cumsum(220 + 660 * (t / length) ** 2) / SR)
    e = (t / length) ** 2.2
    return (out * 0.09 + sweep * 0.025) * e


if not CUT:
    add(music, 34.6, riser(34.6, 2.4))
    add(verb_send, 34.6, riser(34.6, 2.4) * 0.5)


def boom(gain=1.0):
    a, t = seg(0, 2.2)
    f = 38 + 50 * np.exp(-t / 0.08)
    ph = 2 * np.pi * np.cumsum(f) / SR
    body = np.sin(ph) * np.exp(-t / 0.7) * 0.4
    air = lp(rng.standard_normal(len(t)), 900) * np.exp(-t / 0.25) * 0.08
    return (body + air) * gain


add(music, CUT or 37.0, boom(0.7 if CUT else 0.55))
add(music, 38.8, boom(0.9))
add(verb_send, 38.8, boom(0.4))


def bell(m, length=3.0, gain=0.06):
    a, t = seg(0, length)
    f = mtof(m)
    sig = np.sin(2 * np.pi * f * t) + 0.4 * np.sin(2 * np.pi * 2.76 * f * t) * np.exp(-t / 0.3) + 0.2 * np.sin(2 * np.pi * 5.4 * f * t) * np.exp(-t / 0.12)
    return sig * np.minimum(1, t / 0.003) * np.exp(-t / 1.1) * gain


for k, m in enumerate([65, 69, 72, 76, 79]):
    s = bell(m, 4.0, 0.045)
    add(music, 57.3 + k * 0.06, s, (k - 2) * 0.2)
    add(verb_send, 57.3 + k * 0.06, s)


# ---------- UI sounds ----------
def click(gain=1.0):
    a, t = seg(0, 0.03)
    n = bp(rng.standard_normal(len(t)), 2000, 9000) * np.exp(-t / 0.004)
    return n * 0.12 * gain


def mouse(t0):
    c = click(1.0)
    c[: int(0.012 * SR)] += np.sin(2 * np.pi * 1800 * np.arange(int(0.012 * SR)) / SR) * 0.02
    add(sfx, t0, c, 0.1)
    add(sfx, t0 + 0.07, click(0.6), 0.1)


def keys(a, b, chars):
    n = max(1, min(chars, int((b - a) / 0.05)))
    for i in range(n):
        tt = a + (b - a) * i / n + rng.uniform(-0.008, 0.008)
        add(sfx, tt, click(rng.uniform(0.35, 0.6)) , rng.uniform(-0.1, 0.1))


def blip(lo=880, hi=1320, gain=1.0):
    a, t = seg(0, 0.16)
    f = lo + (hi - lo) * np.minimum(1, t / 0.06)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.05)
    return s * 0.06 * gain


def chime(gain=1.0):
    s = np.zeros(int(1.6 * SR))
    for k, m in enumerate([88, 95]):  # E6, B6
        b = bell(m, 1.6 - k * 0.07, 0.035 * gain)
        s[int(k * 0.07 * SR) : int(k * 0.07 * SR) + len(b)] += b
    return s


def whoosh(length=0.6, gain=1.0, rising=True):
    a, t = seg(0, length)
    n = rng.standard_normal(len(t))
    out = np.zeros_like(n)
    chunks = 24
    for c in range(chunks):
        lo, hi = c * len(t) // chunks, (c + 1) * len(t) // chunks
        x = c / chunks if rising else 1 - c / chunks
        f = 400 + 3600 * x
        out[lo:hi] = bp(n[lo:hi], f * 0.6, f * 1.5)
    e = np.sin(np.pi * t / length) ** 2
    return out * e * 0.05 * gain


def tick():
    a, t = seg(0, 0.025)
    return np.sin(2 * np.pi * 2400 * t) * np.exp(-t / 0.006) * 0.035


# Scene changes
for t0, g in ((3.95, 0.8), (9.55, 0.8), (12.15, 1.0), (27.6, 0.9), (32.7, 0.8), (36.7, 0.7), (40.0, 1.0), (49.9, 0.6), (52.95, 0.6), (56.8, 0.9)):
    if t0 < CUT:
        continue
    s = whoosh(0.7, g)
    add(sfx, t0, s, -0.2)
    add(verb_send, t0, s * 0.4)
# The 70% counting up
last = -1
for i in range(int(1.2 * SR / 600)):
    t0 = 4.9 + i * 600 / SR
    x = (t0 - 4.9) / 1.2
    v = round(70 * (1 - (1 - x) ** 4))
    if v // 5 != last // 5:
        add(sfx, t0, tick(), 0.0)
        last = v
# Typing
keys(13.0, 13.75, 26)
keys(16.3, 17.5, 40)
keys(20.4, 21.95, 89)
keys(43.3, 44.65, 43)
keys(50.6, 52.5, 68)
# Sending
for t0 in (13.95, 17.7, 22.15):
    add(sfx, t0, blip(), 0.1)
add(sfx, 45.1, blip(), 0.1)
# Cursor presses
for t0 in (41.6, 42.45, 43.1, 45.05, 48.35, 49.75):
    mouse(t0)
# Things that pass
for t0, g in ((15.9, 0.5), (20.2, 1.0), (25.95, 1.0), (31.3, 1.1), (48.45, 1.3)):
    c = chime(g)
    add(sfx, t0, c, 0.15)
    add(verb_send, t0, c * 0.7)
# The cost test's rows filling in, and the add-on rows arriving
for t0 in (30.4, 31.2):
    add(sfx, t0, blip(1200, 1500, 0.5), -0.1)
for t0 in (53.6, 53.85, 54.1, 54.35):
    add(sfx, t0, blip(700, 900, 0.45), 0.0)
# Menu opening and the add-on appearing in the sidebar
add(sfx, 41.7, whoosh(0.25, 0.35))
add(sfx, 48.75, blip(660, 990, 0.6), -0.3)


# ---------- Reverb: a convolved tail of decaying noise ----------
ir_len = int(2.4 * SR)
ti = np.arange(ir_len) / SR
ir = np.stack([lp(rng.standard_normal(ir_len), 6000) * np.exp(-ti / 0.55) for _ in range(2)])
ir[:, : int(0.012 * SR)] = 0
ir /= np.sqrt((ir ** 2).sum(axis=1, keepdims=True))
wet = np.stack([fftconvolve(verb_send[c], ir[c])[:N] for c in range(2)]) * 0.35

mix = music + wet + sfx * 1.5
if "--levels" in sys.argv:
    def db(x, a, b):
        x = x[:, int(a * SR) : int(b * SR)]
        return 20 * np.log10(np.sqrt((x ** 2).mean()) + 1e-9)
    for name, a, b in (("intro", 0.5, 12), ("auto", 14, 27), ("typing", 20.4, 21.95), ("build", 33, 37), ("creator", 42, 57), ("end", 57.5, 60)):
        print(f"{name:8} music {db(music + wet, a, b):6.1f} dB   sfx {db(sfx, a, b):6.1f} dB")
mix = hp(mix, 28)[:, int(CUT * SR) :]
# Fade in and out; a cut opens on its hit, so its fade is short.
fade = np.ones(mix.shape[1])
fin = int((0.08 if CUT else 0.3) * SR)
fade[:fin] = np.linspace(0, 1, fin)
fade[-int(1.6 * SR) :] = np.linspace(1, 0, int(1.6 * SR)) ** 1.5
mix *= fade
# A gentle limiter
peak = np.max(np.abs(mix))
mix = np.tanh(mix / peak * 1.6) / np.tanh(1.6) * 0.89

wavfile.write(sys.argv[1], SR, (mix.T * 32767).astype(np.int16))
print(sys.argv[1], f"{DUR - CUT:.2f}s")
