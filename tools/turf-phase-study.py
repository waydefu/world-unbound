"""Offline phase-only spectral probe. Run from repo root; NumPy/SciPy required.
Not a renderer: a single pigment channel of the shipped tip atlas, fixed box mips,
horizontal plane, no lighting, wind, projection, geometry, anisotropy or derivative mips.
"""
import subprocess
import numpy as np
from scipy.ndimage import map_coordinates
code = """const fs=require('fs'),ts=require('typescript');const load=(p,req)=>{const x={};new Function('exports','require',ts.transpileModule(fs.readFileSync(p,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(x,req);return x};const h=load('src/world/hash.ts',()=>{});const n=load('src/world/noiseTile.ts',()=>h);process.stdout.write(Buffer.from(n.generateNoiseTile()));"""
noise = np.frombuffer(subprocess.check_output(['node','-e',code]),dtype=np.uint8).reshape(256,256,4)/255
at = np.fromfile('assets/grass/sod-world-canopy.bin',dtype=np.uint8,offset=16).reshape(3,256,256,4)/255
N = 1024
X,Z = np.meshgrid(np.arange(N)*32/N-16,np.arange(N)*32/N-16)
def sample(a,u,v):
    coord = np.array([v*a.shape[0]-.5,u*a.shape[1]-.5])
    return np.stack([map_coordinates(a[...,i],coord,order=1,mode='grid-wrap',prefilter=False)
                     for i in range(a.shape[2])],axis=-1)
def hashpcg(seed):
    state = (seed.astype(np.uint32)*np.uint32(747796405)+np.uint32(2891336453)).astype(np.uint32)
    word = (((state>>((state>>28)+4))^state)*np.uint32(277803737)).astype(np.uint32)
    bits = (word>>22)^word
    return np.stack([bits>>20,(bits>>8)&4095],axis=-1)/4096
R = np.array([[.93,-.37],[.37,.93]])/np.hypot(.93,.37)
P = np.stack([X,Z],-1)
Q = P@R.T/4
I = np.floor(Q)
F = Q-I
S = F*F*(3-2*F)
seed = I[...,0]+1024 + (I[...,1]+1024)*4096
H00,H10,H01,H11 = [hashpcg(seed+k) for k in [0,1,4096,4097]]
H = (1-S[...,1:])*(H00*(1-S[...,:1])+H10*S[...,:1])+S[...,1:]*(H01*(1-S[...,:1])+H11*S[...,:1])
warp = .60*(2*H-1)
def mip(a,m):
    s=2**m
    return a.reshape(a.shape[0]//s,s,a.shape[1]//s,s,a.shape[-1]).mean(axis=(1,3))
macro = sample(mip(noise,2),X/37,Z/37)[...,2]*2-1
grain = sample(mip(noise,2),X/5.3,Z/5.3)[...,3]*2-1
RG = sample(mip(noise,2),(X*.93-Z*.37)/4.6+macro*.42,(X*.37+Z*.93)/4.6-macro*.31)[...,:2]
uvs = {'oldRG':P+(RG-.5)*.72,'macroGrain':P+.4*np.stack([macro,grain],-1),'B2Hash':P+warp}
win = np.outer(np.hanning(N),np.hanning(N))
def metrics(a):
    a=(a-a.mean())*win
    spectrum=np.abs(np.fft.fft2(a))**2
    spectrum[0,0]=0
    corr=np.corrcoef(a[:,32:].flat,a[:,:-32].flat)[0,1]
    return round(float(spectrum.max()/spectrum.sum()*100),5),round(float(corr),5),round(float(np.std(a)),6)
for m in (3,4,5):
    print('mip',m,'[peak power %, 1m autocorr, windowed RMS]')
    for name,uv in uvs.items():
        print(name,metrics(sample(mip(at[2],m),uv[...,0],uv[...,1])[...,3]))
