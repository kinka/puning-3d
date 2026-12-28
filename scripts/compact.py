"""从原网格生成厘米级传输副本，仅保留市内地形与法线所需的邻域。"""
import gzip, json
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import maximum_filter

root=Path('web/data')
m=json.loads((root/'model.json').read_bytes())
a=np.fromfile(root/'dem.bin','<f4').reshape(m['size'][::-1])
keep=np.zeros(a.shape,bool)
with (root/'terrain.bin').open('rb') as f:
    for t in m['terrain']:
        x,y=(np.array([t['x'],t['y']])-m['lo'])//30
        mask=np.unpackbits(np.fromfile(f,'u1',2048),bitorder='little').reshape(128,128)
        keep[y:y+128,x:x+128]|=mask.astype(bool)
        extra=np.fromfile(f,'<f4',t['extra']*2).reshape(-1,2)
        i,j=((extra-m['lo'])//30).astype(int).T
        keep[j,i]=True
keep=maximum_filter(keep,size=7)
q=np.rint(a.astype('f8')*100).astype('<i4')*keep
delta=np.diff(np.diff(q,axis=1,prepend=np.zeros_like(q[:,:1])),axis=0,prepend=np.zeros_like(q[:1]))
blob=gzip.compress(delta.astype('<i4').tobytes(),compresslevel=6,mtime=0)
(root/'grid.bin').write_bytes(blob)
print('传输高程',len(blob),'B，保留格点',keep.sum(),'最大量化误差',np.abs(q[keep]/100-a[keep]).max())
# 传输只需质心、屋顶与高度，省去用于核查的面积列。
points=np.fromfile(root/'points.bin','<f4').reshape(-1,5)
(root/'centres.bin').write_bytes(gzip.compress(points[:,:4].tobytes(),mtime=0))
for year in (2019,2026):
    folder=root/'observations'
    with Image.open(folder/f'{year}.webp') as im:
        im.thumbnail((2048,2048),Image.Resampling.LANCZOS)
        im.save(folder/f'{year}-small.webp',quality=87,method=6)
        print(year,im.size)
