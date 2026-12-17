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
for duration in [15, 42]:
    path = Path('../video') / f'Liner-Code-In-Plain-Sight-{duration}s.mp4'
    info = json.loads(check_output(['ffprobe','-loglevel','error','-of','json','-show_streams',str(path)]))
    video,audio = info['streams']
    assert (video['codec_name'],video['width'],video['height'],video['r_frame_rate']) == ('h264',1920,1080,'30/1')
    assert (audio['codec_name'],audio['channels'],audio['sample_rate']) == ('aac',2,'48000')
    assert all(abs(float(s['duration'])-duration)<.002 for s in [audio,video])
    opts = ['ffmpeg','-loglevel','error','-xerror','-threads','3','-i',str(path)]
    run(opts+['-map','0:a','-f','null','-'],check=True)
    pix = check_output(opts+['-vf','scale=192:108','-pix_fmt','gray','-f','rawvideo','-'])
    frames = np.frombuffer(pix,dtype=np.uint8).reshape(-1,108,192)
    assert len(frames) == duration * 30
    assert frames.max((1,2)).min() > 23
    changes = np.abs(np.diff(frames.astype(np.int16),axis=0)).mean((1,2))
    end = 12.3 if duration==15 else 18*240/117
    assert not (changes[:int(end*30)]==0).any(), 'Unexpected repeated frame'
    print(path, len(frames), 'frames. Matched A/V duration. No blank frames.')
