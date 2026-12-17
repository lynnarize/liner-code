# python3 tools/export.py [names...]   turns the filmed takes (frames at the times they were shown) into the frames the ad
# plays in its window: a steady 30 a second, 2080 wide (the sidebar take 3120, since the ad moves far in on it; the
# Design and Security take 2320, as filmed, since it is shown whole); and takes.js with each take's rate, start and
# named moments. `ask`, `live` and `faces` are this ad's own (rig/takes); the Grok Bot ones are the room ad's
# (../../room-0.3.6/source/rig/takes).
import json, os, subprocess, shutil, sys
here = os.path.dirname(os.path.abspath(__file__)); base = os.path.join(here, '..')
own = os.path.join(base, 'rig', 'takes'); room = os.path.join(base, '..', '..', 'room-0.3.6', 'source', 'rig', 'takes'); out = os.path.join(base, 'takes')
NAMES = {'ask': 2080, 'live': 3120, 'faces': 2320, 'bot-chat': 2080, 'bot-box': 2080}
FPS = 30
only = sys.argv[1:]; meta = {}
for name, w in NAMES.items():
    src = os.path.join(own if os.path.isdir(os.path.join(own, name)) else room, name)
    m = json.load(open(os.path.join(src, 'meta.json'))); fr = m['frames']
    a, b = 0.1, m['marks']['end']
    dst = os.path.join(out, name); n = int((b - a) * FPS)
    if not only or name in only:
        shutil.rmtree(dst, ignore_errors=True); os.makedirs(dst)
        j = 0; lines = []; held = None
        hold = (m['marks']['check'] - 0.08, m['marks']['checked'] + 0.12) if 'check' in m['marks'] else None
        for i in range(n):
            t = a + i / FPS
            while j + 1 < len(fr) and fr[j + 1] <= t: j += 1
            # A take that photographed itself (marks `check` and `checked`) holds the frame from just before across that.
            if hold and hold[0] <= t <= hold[1]:
                if held is None: held = j if fr[j] < hold[0] else max(0, j - 1)
                while held > 0 and fr[held] >= hold[0]: held -= 1
                k = held
            else: k = j
            lines.append("file '%s'\nduration %.6f\n" % (os.path.join(src, '%05d.jpg' % k).replace("'", "'\\''"), 1 / FPS))
        lst = os.path.join(dst, 'list.txt'); open(lst, 'w').write(''.join(lines))
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-vf', ('crop=%s,' % m['crop'] if m.get('crop') else '') + 'scale=%d:%d:flags=lanczos' % (w, w * 5 // 8), '-fps_mode', 'passthrough', '-q:v', '2', '-start_number', '0', os.path.join(dst, '%04d.jpg')], check=True, stderr=subprocess.PIPE)
        os.remove(lst)
    meta[name] = {'fps': FPS, 't0': a, 'n': len(os.listdir(dst)), 'marks': m['marks']}
    print(name, meta[name]['n'], 'frames', m['marks'])
open(os.path.join(base, 'takes.js'), 'w').write('// The live takes: for each, its frames a second, the take second its first frame shows, how many frames, and its named moments (seconds into the take).\nwindow.TAKES = ' + json.dumps(meta) + ';\n')
