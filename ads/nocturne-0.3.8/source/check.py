"""Run after export from source/ to check both ads, including all decoded frames."""
from pathlib import Path
from subprocess import check_output, run
import json
import numpy as np

for meta in Path('frames').glob('*.json'):
    info = json.loads(meta.read_text())
    assert info['mark'] == 'line'
    assert all(x == 18 and w == 12 for x,y,w,h in info['rects']['.lc-sb-row .lc-mk'])
    assert meta.with_suffix('.png').exists()
for duration in [15, 53.625]:
    path = Path('../video') / f'Liner-Code-Nocturne-{round(duration)}s.mp4'
    info = json.loads(check_output(['ffprobe','-loglevel','error','-of','json','-show_streams',str(path)]))
    video,audio = info['streams']
    assert (video['codec_name'],video['width'],video['height'],video['r_frame_rate']) == ('h264',1920,1080,'24/1')
    assert (audio['codec_name'],audio['channels'],audio['sample_rate']) == ('aac',2,'48000')
    assert all(abs(float(s['duration'])-duration)<.002 for s in [audio,video])
    opts = ['ffmpeg','-loglevel','error','-xerror','-threads','3','-i',str(path)]
    run(opts+['-map','0:a','-f','null','-'],check=True)
    pix = check_output(opts+['-vf','scale=192:108','-pix_fmt','gray','-f','rawvideo','-'])
    frames = np.frombuffer(pix,dtype=np.uint8).reshape(-1,108,192)
    assert len(frames) == duration * 24
    lock = 295 if duration==15 else 1077
    tail = 360 if duration==15 else 1202
    peak = frames.max((1,2))
    assert peak[:lock].min()>23
    assert peak[lock:tail].min()>175
    assert (peak[tail:]<8).all()
    changes = np.abs(np.diff(frames.astype(np.int16),axis=0)).mean((1,2))
    assert (changes[:lock-1]>0).all()
    cuts = [49,98,148,222,295] if duration==15 else [124,206,388,539,720,866,1077,1202]
    print(path, len(frames),'frames. Matched A/V duration. Cut differences',changes[np.array(cuts)-1].round(2))
