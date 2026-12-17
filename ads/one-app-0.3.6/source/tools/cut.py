# python3 tools/cut.py <song.mp3> song.wav <gain dB>
# Cuts the ad's sound from the slow song in one piece: four bars of its build, the whole second drop (sixteen bars)
# and the eight bars after it to the song's end (four quiet, four fuller), 112 beats, with five beats before them (the last bar of the build's first half, and one beat) for the opening. One fixed gain.
import subprocess, numpy as np, sys
song, outwav, gain_db = sys.argv[1], sys.argv[2], float(sys.argv[3])
SR = 48000
raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', song, '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
x = np.frombuffer(raw, np.float32).reshape(-1, 2)
BEAT = 0.68212; DROP = 130.9608 - 0.009  # the second drop's first kick
a = DROP - 21 * BEAT; b = DROP + 96 * BEAT
i = lambda t: int(round(t * SR))
y = x[i(a):i(b)].copy()
fi = int(0.5 * SR); y[:fi] *= (np.sin(np.linspace(0, np.pi / 2, fi)) ** 2)[:, None]
fo = int(3.4 * SR); y[-fo:] *= (np.cos(np.linspace(0, np.pi / 2, fo)) ** 2)[:, None]
y *= 10 ** (gain_db / 20)
print('from', a, 'seconds', len(y) / SR, 'peak', float(abs(y).max()))
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a', 'pcm_s24le', outwav], input=y.astype(np.float32).tobytes(), check=True)
