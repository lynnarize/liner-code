# python3 tools/window_take.py SRC NAME [mark=seconds ...]   turns a recording of a real window (a folder of NNNNN.jpg and
# times.txt, "index time" a line, as rig/window-rec.sh writes) into a take like the rig's own in rig/takes/NAME, so
# tools/export.py handles it with the rest. A mark may be "from=…" or "to=…" to keep only that stretch, and "crop=w:h:x:y"
# cuts every frame to that part of the window (a window that is not 16 by 10 would be stretched otherwise).
import json, os, shutil, sys
here = os.path.dirname(os.path.abspath(__file__)); src, name = sys.argv[1], sys.argv[2]
args = dict(a.split('=') for a in sys.argv[3:]); crop = args.pop('crop', None)
marks = {k: float(v) for k, v in args.items()}
rows = [l.split() for l in open(os.path.join(src, 'times.txt')) if l.strip()]
t0 = float(rows[0][1]); a = marks.pop('from', 0.0); b = marks.pop('to', float(rows[-1][1]) - t0)
dst = os.path.join(here, '..', 'rig', 'takes', name); shutil.rmtree(dst, ignore_errors=True); os.makedirs(dst)
frames = []
for i, t in rows:
    t = float(t) - t0
    if t < a or t > b: continue
    shutil.copy(os.path.join(src, '%05d.jpg' % int(i)), os.path.join(dst, '%05d.jpg' % len(frames))); frames.append(round(t - a, 3))
m = {'start': 0, **{k: round(v - a, 3) for k, v in marks.items()}, 'end': round(frames[-1], 3)}
json.dump({'frames': frames, 'marks': m, **({'crop': crop} if crop else {})}, open(os.path.join(dst, 'meta.json'), 'w'))
print(name, len(frames), 'frames', m)
