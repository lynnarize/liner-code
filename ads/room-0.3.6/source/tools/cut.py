# Cuts the ad's sound from the song: bars 44 to 56, then bars 60 to 65.5, joined on the bar line, at one fixed gain.
import subprocess, numpy as np, sys
song, outwav, gain_db = sys.argv[1], sys.argv[2], float(sys.argv[3])
SR=48000
raw=subprocess.run(['ffmpeg','-v','error','-i',song,'-ac','2','-ar',str(SR),'-f','f32le','-'],capture_output=True,check=True).stdout
x=np.frombuffer(raw,np.float32).reshape(-1,2)
BEAT=0.68212; G48=130.9608-0.009
a0=G48-16*BEAT; a1=G48+32*BEAT; b0=G48+48*BEAT; b1=G48+(64+6)*BEAT
i=lambda t:int(round(t*SR)); X=int(0.012*SR)
A=x[i(a0):i(a1)+X].copy(); B=x[i(b0):i(b1)].copy()
r=np.linspace(0,1,X)[:,None]
# The join: the first part runs 12 ms past the bar line and gives way to the second over those 12 ms.
A[-X:]*=np.cos(r*np.pi/2); B[:X]=B[:X]*np.sin(r*np.pi/2)+A[-X:]
y=np.concatenate([A[:-X],B])
fi=int(0.03*SR); y[:fi]*=np.linspace(0,1,fi)[:,None]
fo=int(3.0*SR); y[-fo:]*=(np.cos(np.linspace(0,np.pi/2,fo))**2)[:,None]
y*=10**(gain_db/20)
print('seconds',len(y)/SR,'peak',float(abs(y).max()))
subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(SR),'-ac','2','-i','-','-c:a','pcm_s24le',outwav],input=y.astype(np.float32).tobytes(),check=True)
