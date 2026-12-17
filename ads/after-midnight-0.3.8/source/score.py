"""After Midnight • 140 bpm half-time • synths, felt keys, mallets and room impulse."""
import numpy as np
from scipy.signal import butter,sosfilt,fftconvolve
from scipy.io.wavfile import write
R=48000
dur=1287/24
rng=np.random.default_rng(380)
N=round(R*dur)
a=np.zeros((2,N)); send=a.copy()
beat=60/140
def filt(x,f,mode='low'):
 return sosfilt(butter(2,f,btype=mode,fs=R,output='sos'),x)
def put(at,w,g,p=0,v=.32):
 i=int(R*at);j=min(N,i+len(w))
 if j<=i: return
 for k,z in enumerate([1-p,1+p]):
  part=w[:j-i]*g*np.sqrt(z*.5)
  a[k,i:j]+=part
  send[k,i:j]+=part*v
def sec(t):return np.arange(round(R*t))/R
def hz(m):return 440*2**((m-69)/12)
def sn(x):return np.sin(np.pi*2*x)
def key(at,m,g,p=0,life=.63,bright=1):
 t=sec(5*life);x=t*hz(m)
 y=sn(x)+.35*sn(x*1.0014)+bright*(.38*sn(x*2.001)*np.exp(-t*3)+.16*sn(x*3.006)*np.exp(-t*7)+.08*sn(x*5.04)*np.exp(-t*14))
 y=y*(1-np.exp(-t*180))*np.exp(-t/life)
 y+=filt(rng.normal(size=t.shape),1300)*np.exp(-t*29)*.16
 put(at,y,g,p,.5)
def pad(at,chord,length,g):
 t=sec(length+1.8)
 env=np.minimum(1,t/.88)*np.clip(1-(t-length)/1.8,0,1)
 for k,m in enumerate(chord):
  x=t*hz(m)
  for d in [-1,1]:
   ph=x*(1+d*.0022)+rng.random()+.034*sn(t*.52)
   put(at,(sn(ph)+.16*sn(ph*2)+.065*sn(ph*3))*env**1.5,g*.43,d*.63,.26)
def tick(at,p=0,g=.035,tone=1350):
 t=sec(.15)
 y=(filt(rng.normal(size=t.shape),3600)+sn(t*tone)*.54+sn(t*tone*1.42)*.3)*np.exp(-t*88)*(1-np.exp(-t*4700))
 put(at,y,g,p,.28)
def thud(at,g):
 t=sec(.58);put(at,sn(47*t+.91*(1-np.exp(-33*t)))*np.exp(-9*t)*(1-np.exp(-320*t)),g,0,.04)
def air(at,n,g):
 t=sec(n+.9)
 for p in [-.78,.78]:
  y=filt(filt(rng.normal(size=t.shape),2600),350,'high')
  put(at-n,y*np.where(t<=n,(t/n)**2.6,np.exp(-(t-n)*6)),g,p,.55)
pad(0,[45,52,59,64],4.4,.044)
key(.12,69,.09,-.12,1.16)
for i,m in enumerate([76,71,69,64,71,64,59,64,71,76,81,83]):
 tick(.22+beat*i,(-1)**i*.33,.015+i*.002,730+i*97)
 key(.22+beat*i,m,.014+.003*i,(-1)**i*.28,.26)
air(5.16,2.48,.115)
# Each phrase is two bars. The upper voice changes as the camera travels.
prog=[[38,45,52,54,57,61],[45,52,56,59,61,64],[40,47,54,56,59,62],[42,49,52,57,59,61],
      [38,45,52,54,57,61],[45,52,56,59,61,64],[40,47,54,56,59,62],[42,49,52,57,59,61],[38,45,52,54,57,61],
      [47,54,57,61,64,69],[40,47,54,56,59,62],[45,52,56,59,61,64],[38,45,52,54,57,61]]
mel=[[76,73,69],[71,73,76],[78,76,71],[73,69,68],[69,73,81],[80,76,73],[71,76,78],[73,76,71],[69,64,66],[66,64,61],[59,64,68],[69,64,61],[57,64,69]]
for i,c in enumerate(prog):
 b=5.16667+8*i*beat
 loud=[1,.95,1,.86,1,.87,.98,.84,.69,.69,.57,.66,.32][i]
 pad(b-.34,c[1:],beat*7.4,.053*loud)
 key(b,c[0],.218*loud,0,1.64,.53)
 for j,m in enumerate(mel[i]):
  key(b+beat*[0,3,5.5][j],m,[.109,.082,.071][j]*loud,[-.14,.18,-.08][j],.76 if i<8 else 1.1,.86 if i<8 else .35)
 for j in range(16):
  t=b+j*.5*beat+rng.normal()*.004
  if i<8:
   k=[1,3,4,2,3,5,4,3,2,4,3,5,1,3,4,5][j]
   key(t,c[k]+(12 if j%4==3 else 0),loud*(.029+.018*(j%2==0)),.36*sn(j/8),.208,.65)
  if j%2==0: tick(t,rng.uniform(-.46,.46),.023*loud,920+rng.random()*1000)
  if j in (0,8) or (i<8 and j==11):thud(t,loud*(.165 if j==0 else .103))
  if j in (4,12) and i<8:
   t0=sec(.17);put(t,filt(rng.normal(size=t0.shape),3300)*np.exp(-28*t0),.042,.15,.45)
for j,x in enumerate([6.5,9.55,11.8,13.8,17.2,19.9,24.125,25,26.3,27.7,31.33,33.3,37.48,44.875]):
 tick(x,(-1)**j*.23,.062,1220 if j%2 else 810)
for i in range(33):tick(38.55+i*.086+rng.uniform(-.02,.02),rng.uniform(-.28,.28),rng.uniform(.015,.042),rng.uniform(510,1310))
for x in [8.58,16.16,22.46,30,36.08,44.875]:air(x,1.52,.062 if x!=36.08 else .135)
key(44.875,81,.058,.07,1.32,.4)
for k in range(2):
 t=sec(3.6);ir=filt(rng.normal(size=t.shape),4150)*np.exp(-t*2.2)*np.minimum(t/.04,1)
 ir/=np.linalg.norm(ir)
 a[k]+=fftconvolve(send[k],ir)[:N]*.87
 for m in range(1,4):
  delay=round(beat*.75*m*R)
  a[k,delay:]+=send[(k+m)%2,:-delay]*(.43**m)
 a[k]=filt(a[k],30,'high')*np.clip((dur-sec(dur))/2.8,0,1)**1.8
a=np.tanh(1.39*a)
write('song.wav',R,(a.T*30000).astype('int16'))
