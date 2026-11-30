# python3 sheet.py <take> <out.jpg>   six frames of a take, evenly through its time, with their seconds
import json, subprocess, sys
d, out = sys.argv[1], sys.argv[2]; m = json.load(open(d + '/meta.json')); fr = m['frames']; end = m['marks']['end']
picks = []
for k in range(6):
    t = end * (k + 0.5) / 6; i = max(j for j, x in enumerate(fr) if x <= t or j == 0); picks.append(i)
ins = sum((['-i', '%s/%05d.jpg' % (d, i)] for i in picks), [])
subprocess.run(['ffmpeg', '-v', 'error', '-y', *ins, '-filter_complex', ''.join('[%d]scale=800:-1[v%d];' % (k, k) for k in range(6)) + ''.join('[v%d]' % k for k in range(6)) + 'xstack=inputs=6:layout=0_0|w0_0|0_h0|w0_h0|0_h0+h1|w0_h0+h1', '-q:v', '4', out], check=True)
print(m['size'], [round(fr[i], 2) for i in picks], m['marks'])
