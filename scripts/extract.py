"""筛掉与市界外包框无交集的要素，保留原始 ID 和坐标。"""
import json, ijson, numpy as np, shapely as s
from pyproj import Transformer
from pathlib import Path
from collections import Counter
import fetch

raw=Path('raw')
tr=Transformer.from_crs(4326,3857,always_xy=True)
b=s.box(*tr.transform(115.71,23.09),*tr.transform(116.36,23.54))
keys=set()
counts=Counter()
with (raw/'subset.jsonl').open('wb') as out:
    for name in ['part1.geojson','part2.geojson']:
        def emit(batch):
            geom=s.from_geojson(batch)
            for i in np.flatnonzero(s.intersects(geom,b)):
                line=batch[i]; p=json.loads(line)['properties']
                k=p['source']+str(p['id'])+p['region']
                keys.add(k); counts[p['source']]+=1
                out.write(line+b'\n')
        batch=[]
        for line in (raw/name).open('rb'):
            if b'"type": "Feature"' in line:
                batch.append(line.strip().rstrip(b','))
                if len(batch)==10000:
                    emit(batch); batch=[]
        if batch: emit(batch)
print('外接框',counts,len(keys),flush=True)
with (raw/'gba.json').open('rb') as f:
    h={k:v['height'] for k,v in ijson.kvitems(f,'',use_float=True) if k in keys}
print('高度匹配',len(h),'分位数', np.percentile([v for v in h.values() if v is not None],[0,10,50,90,100]))
(raw/'height.json').write_text(json.dumps(h))
