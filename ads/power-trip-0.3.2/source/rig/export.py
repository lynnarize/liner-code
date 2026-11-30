# python3 rig/export.py   turns the filmed takes (rig/takes, 2x frames at the times they were shown) into the frames
# the ads play: a steady rate, the ad's window size, and takes.js with each take's rate, start and named moments.
import json, os, subprocess, shutil
# OUT=<an ad's source folder> writes the frames and takes.js there (the second ad has takes of its own); else here.
here = os.path.dirname(os.path.abspath(__file__)); base = os.environ.get('OUT') or os.path.join(here, '..'); out = os.path.join(base, 'takes')
W, H = 1538, 850
# name: (from second, to second, frames a second)
PLAN = {'ask': (0.2, 11.6, 30), 'team': (0.3, 7.2, 30), 'changes': (0.3, 7.9, 30), 'wall': (0.4, 10.2, 30), 'design': (0.2, 30.2, 12), 'sec': (0.4, 8.9, 30)}
# With names after the command only those takes are cut again; the others keep their entry in takes.js.
import sys, re
only = sys.argv[1:]
old = os.path.join(base, 'takes.js')
meta = json.loads(re.search(r'window\.TAKES = (.*);', open(old).read()).group(1)) if only and os.path.exists(old) else {}
for name, (a, b, fps) in PLAN.items():
    if only and name not in only: continue
    src = os.path.join(here, 'takes', name); m = json.load(open(os.path.join(src, 'meta.json'))); fr = m['frames']
    dst = os.path.join(out, name); shutil.rmtree(dst, ignore_errors=True); os.makedirs(dst)
    n = int((b - a) * fps); j = 0; lines = []
    for k in range(n):
        t = a + k / fps
        while j + 1 < len(fr) and fr[j + 1] <= t: j += 1
        lines.append("file '%s'\nduration %.6f\n" % (os.path.join(src, '%05d.jpg' % j).replace("'", "'\\''"), 1 / fps))
    lst = os.path.join(dst, 'list.txt'); open(lst, 'w').write(''.join(lines))
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-vf', 'scale=%d:%d:flags=lanczos' % (W, H), '-fps_mode', 'passthrough', '-q:v', '3', '-start_number', '0', os.path.join(dst, '%04d.jpg')], check=True, stderr=subprocess.DEVNULL)
    os.remove(lst); got = len(os.listdir(dst))
    meta[name] = {'fps': fps, 't0': a, 'n': got, 'marks': m['marks']}
    print(name, 'frames', got, 'of', n)
open(os.path.join(base, 'takes.js'), 'w').write('// The live takes: for each, its frames a second, the take second its first frame shows, how many frames, and its named moments (seconds into the take).\nwindow.TAKES = ' + json.dumps(meta) + ';\n')
