# python3 tools/export.py [names...]   turns the filmed takes (pictures at the times they were shown, in the scratchpad)
# into the pictures the film plays: a steady 30 a second, at the size filmed, in takes/<name>/0000.jpg...; and takes.js
# with each take's rate, start, window size, named moments, named rectangles and the pointer's path.
import json, os, subprocess, shutil, sys
here = os.path.dirname(os.path.abspath(__file__)); base = os.path.join(here, '..')
RAW = os.environ.get('RAW', '/private/tmp/claude-501/s/860357276790/scratchpad/takes'); out = os.path.join(base, 'takes')
FPS = 30
# For each take: the width its pictures are kept at, and the part of it (seconds) the film uses, None for all of it.
NAMES = json.load(open(os.path.join(here, 'takes.json')))
only = sys.argv[1:]; meta = {}
for name, spec in NAMES.items():
    src = os.path.join(RAW, name)
    if not os.path.isfile(os.path.join(src, 'meta.json')): print('no take', name); continue
    m = json.load(open(os.path.join(src, 'meta.json'))); fr = m['frames']
    a = spec.get('from', 0.05); b = min(spec.get('to', 1e9), m['marks']['end'])
    w = spec.get('w', m['size'][0]); h = round(w * m['size'][1] / m['size'][0])
    dst = os.path.join(out, name); n = int((b - a) * FPS)
    if not only or name in only:
        shutil.rmtree(dst, ignore_errors=True); os.makedirs(dst)
        j = 0; lines = []
        for i in range(n):
            t = a + i / FPS
            while j + 1 < len(fr) and fr[j + 1] <= t: j += 1
            lines.append("file '%s'\nduration %.6f\n" % (os.path.join(src, '%05d.jpg' % j).replace("'", "'\\''"), 1 / FPS))
        lst = os.path.join(dst, 'list.txt'); open(lst, 'w').write(''.join(lines))
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-vf', 'scale=%d:%d:flags=lanczos' % (w, h), '-fps_mode', 'passthrough', '-q:v', '2', '-start_number', '0', os.path.join(dst, '%04d.jpg')], check=True)
        os.remove(lst)
    meta[name] = {'fps': FPS, 't0': a, 'n': len([f for f in os.listdir(dst) if f.endswith('.jpg')]), 'vw': m.get('vw', 1280), 'vh': m.get('vh', 800), 'marks': m['marks'], 'rects': m.get('rects', {}), 'pointer': m.get('pointer', []), 'presses': m.get('presses', [])}
    print(name, meta[name]['n'], 'pictures', m['marks'])
open(os.path.join(base, 'takes.js'), 'w').write('// The live takes: for each, its pictures a second, the take second its first picture shows, how many, the window in points, its named moments (seconds into the take), named rectangles (points) and the pointer.\nwindow.TAKES = ' + json.dumps(meta) + ';\n')
