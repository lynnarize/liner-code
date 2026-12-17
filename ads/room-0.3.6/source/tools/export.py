# python3 tools/export.py [names...]   turns the filmed takes (rig/takes: 2x frames at the times they were shown) into
# the frames the film plays on the laptop's screen: a steady 30 a second at the full 2560 by 1600, so a close shot of
# the screen stays sharp, and takes.js with each take's rate, start and named moments.
import json, os, subprocess, shutil, sys, re
here = os.path.dirname(os.path.abspath(__file__)); base = os.path.join(here, '..'); src0 = os.path.join(base, 'rig', 'takes'); out = os.path.join(base, 'takes')
W, H, FPS = 2560, 1600, 30
only = sys.argv[1:]
old = os.path.join(base, 'takes.js')
meta = json.loads(re.search(r'window\.TAKES = (.*);', open(old).read()).group(1)) if os.path.exists(old) else {}
for name in sorted(os.listdir(src0)):
    if only and name not in only: continue
    src = os.path.join(src0, name)
    if not os.path.exists(os.path.join(src, 'meta.json')): continue
    m = json.load(open(os.path.join(src, 'meta.json'))); fr = m['frames']
    a, b = 0.1, m['marks']['end']
    dst = os.path.join(out, name); shutil.rmtree(dst, ignore_errors=True); os.makedirs(dst)
    n = int((b - a) * FPS); j = 0; lines = []
    for k in range(n):
        t = a + k / FPS
        while j + 1 < len(fr) and fr[j + 1] <= t: j += 1
        lines.append("file '%s'\nduration %.6f\n" % (os.path.join(src, '%05d.jpg' % j).replace("'", "'\\''"), 1 / FPS))
    lst = os.path.join(dst, 'list.txt'); open(lst, 'w').write(''.join(lines))
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-vf', ('crop=%s,' % m['crop'] if m.get('crop') else '') + 'scale=%d:%d:flags=lanczos' % (W, H), '-fps_mode', 'passthrough', '-q:v', '3', '-start_number', '0', os.path.join(dst, '%04d.jpg')], check=True)
    os.remove(lst); got = len(os.listdir(dst))
    meta[name] = {'fps': FPS, 't0': a, 'n': got, 'marks': m['marks']}
    print(name, 'frames', got, 'of', n, 'marks', m['marks'])
open(old, 'w').write('// The live takes: for each, its frames a second, the take second its first frame shows, how many frames, and its named moments (seconds into the take).\nwindow.TAKES = ' + json.dumps(meta) + ';\n')
