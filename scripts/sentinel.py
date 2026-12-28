"""Earth Search 选景、分窗缓存和像元级合成。运行目录为仓库根。"""
from pathlib import Path
import json, sys, time, subprocess
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import rasterio as rio
from rasterio.features import rasterize
from rasterio.windows import from_bounds
from shapely.ops import polygonize
import shapely as shp
from pyproj import Transformer
from scipy import ndimage as ndi

raw=Path('raw'); raw.mkdir(exist_ok=True)
cache=raw/'s2'; cache.mkdir(exist_ok=True)
manifest=Path('scripts/scenes.json')
dates={2019:['2019-11-08','2019-11-18','2019-10-04'],2026:['2026-11-21','2026-11-01','2026-10-07']}
def selected(y,key):
    # 11 月 1 日的 MM 景在北缘有缺测带。
    return ['2026-11-21','2026-11-11','2026-10-07'] if y==2026 and key=='MM' else dates[y]

bands=['red','green','blue','nir','swir16','scl']
project=Transformer.from_crs(4326,32650,always_xy=True).transform

def boundary():
    rel=next(e for e in json.loads((raw/'boundary.json').read_bytes())['elements'] if e['id']==3283325)
    def rings(role):
        lines=[shp.LineString([project(p['lon'],p['lat']) for p in m['geometry']]) for m in rel['members'] if m['role']==role]
        return shp.union_all(list(polygonize(lines)))
    return rings('outer').difference(rings('inner'))

city=boundary()
x0,y0,x1,y1=[int(1000*(np.floor if s<0 else np.ceil)(v/1000)) for v,s in zip(city.bounds,[-.5,-.5,.5,.5])]
shape=((y1-y0)//10,(x1-x0)//10)
transform=rio.transform.from_origin(x0,y1,10,10)

def pieces():
    for key in ['ML','LL','MM','LM']:
        a,b=(x0,405000) if key[0]=='L' else (405000,x1)
        c,d=(y0,2595000) if key[1]=='L' else (2595000,y1)
        sub=city.intersection(shp.box(a,c,b,d))
        if sub.is_empty: continue
        bounds=tuple(int(1000*(np.floor if s<0 else np.ceil)(v/1000)) for v,s in zip(sub.bounds,[-.5,-.5,.5,.5]))
        yield key,bounds

def catalogue():
    scenes={}
    for y in dates:
        path=raw/f'{y}.json'
        if not path.exists():
            subprocess.run(['curl','-fsSG','https://earth-search.aws.element84.com/v1/search','--data-urlencode','collections=sentinel-2-l2a','--data-urlencode','bbox=115.72,23.09,116.36,23.54','--data-urlencode',f'datetime={y}-09-01T00:00:00Z/{y}-12-27T23:59:59Z','--data-urlencode','limit=500','-o',str(path)],check=True)
        for f in json.loads(path.read_bytes())['features']:
            p=f['properties']; date=p['datetime'][:10];key=p['mgrs:grid_square']
            if key not in dict(pieces()) or date not in selected(y,key) or not p.get('earthsearch:boa_offset_applied') or p['proj:epsg']!=32650:continue
            if p['s2:nodata_pixel_percentage']>10:continue
            scenes.setdefault(date+key,dict(id=f['id'],cloud=p['eo:cloud_cover'],offsetApplied=True,assets={b:f['assets'][b]['href'] for b in bands}))
    manifest.write_text(json.dumps(scenes,indent=2,sort_keys=True)+'\n')

def fetch(job):
    name,url,bounds=job; path=cache/(name+'.npy')
    if path.exists():return
    for attempt in range(3):
        try:
            with rio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',GDAL_HTTP_TIMEOUT='60',GDAL_HTTP_MULTIRANGE='SERIAL',GDAL_HTTP_USERAGENT='PuningLocalAtlas/2'),rio.open('/vsicurl/'+url) as src:
                assert src.crs.to_epsg()==32650
                w=from_bounds(*bounds,src.transform)
                assert min(w.row_off,w.col_off)>=0 and w.col_off+w.width<=src.width and w.row_off+w.height<=src.height
                a=src.read(1,window=w);assert a.shape==(int(w.height),int(w.width))
            np.save(path,a);print(name,a.shape,int(a.max()),flush=True);return
        except rio.errors.RasterioError as e:
            print(name,str(e)[:240],flush=True)
            if attempt==2:raise
            time.sleep(6*(attempt+1))

def download():
    if not manifest.exists():catalogue()
    scenes=json.loads(manifest.read_bytes());jobs=[]
    for key,box in pieces():
        print(key,box,flush=True)
        for y in dates:
            for date in selected(y,key):
                for band in ['scl',*bands[:-1]]:
                    jobs.append((date+key+band,scenes[date+key]['assets'][band],box))
    with ThreadPoolExecutor(3) as pool:list(pool.map(fetch,jobs))

if __name__=='__main__' and 'fetch' in sys.argv:download()
