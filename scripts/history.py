"""按建筑质心读取 GHSL 100 m 原生格网。只从 COG 远程读取研究区窗口。"""
from pathlib import Path
import json, rasterio, numpy as np
from pyproj import Transformer
from rasterio.windows import Window

out=Path('web/data');meta=json.loads((out/'model.json').read_bytes())
records=json.loads((out/'records.json').read_bytes());assert len(records)==meta['count']
xy=np.array([row[1:3] for row in records])+meta['origin']
x,y=Transformer.from_crs(32650,'ESRI:54009',always_xy=True).transform(*xy.T)
years=[1980,1990,2000,2010,2020];values=[]
for year in years:
    path=Path(f'raw/ghsl-{year}.tif')
    if not path.exists():
        url=f'https://jrc-ghsl.s3.eu-central-1.amazonaws.com/ghs-built-s/r2023a/54009/100m/{year}/GHS_BUILT_S_E{year}_GLOBE_R2023A_54009_100_V1_0.tif'
        with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',GDAL_HTTP_TIMEOUT='45',GDAL_HTTP_MULTIRANGE='SERIAL'),rasterio.open('/vsicurl/'+url) as src:
            assert src.res==(100.,100.) and src.count==1
            r,c=rasterio.transform.rowcol(src.transform,x,y)
            w=Window(int(c.min()-1),int(r.min()-1),int(c.max()-c.min()+3),int(r.max()-r.min()+3))
            a=src.read(1,window=w)
            with rasterio.open(path,'w',driver='GTiff',count=1,width=w.width,height=w.height,transform=src.window_transform(w),crs=src.crs,dtype=a.dtype,nodata=src.nodata,compress='deflate') as dst:dst.write(a,1)
    with rasterio.open(path) as src:
        r,c=rasterio.transform.rowcol(src.transform,x,y);a=src.read(1,masked=True)[r,c]
        assert not np.ma.getmaskarray(a).any() and a.max()<=10000 and a.min()>=0
        print(year,src.crs.to_authority(),src.shape,src.res,'质心分位',np.percentile(a.data,[0,25,50,75,100]),flush=True);values.append(a.data)
# 用相同的 2020 参照和绝对下限，避免极少建成面积被视作整格已建成。
a=np.stack(values);match=a>=np.maximum(100,a[-1]*.5);first=np.where(match.any(axis=0),np.argmax(match,axis=0),255).astype('uint8')
counts=[]
for i,year in enumerate(years):
    counts.append(int(np.sum(first<=i)));print(year,'推断存量',counts[-1],'首次达到',np.sum(first==i))
assert all(b>a for a,b in zip(counts,counts[1:]))
print('未达到阈值',np.sum(first==255))
first.tofile(out/'epoch.bin');(out/'years.json').write_text(json.dumps(dict(years=years,counts=counts)))
