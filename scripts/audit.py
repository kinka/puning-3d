"""从源文件反查固定随机样本，独立比较浏览器使用的屋顶和墙脚；扫描道路相对平移。"""
from pathlib import Path
import json, random, ijson, csv, collections
import numpy as np, shapely as s
from pyproj import Transformer

root=Path('web/data');raw=Path('raw')
def get(file):return json.loads(file.read_bytes())
m=get(root/'model.json');records=get(root/'records.json');ox,oy=m['origin']
pts=np.fromfile(root/'points.bin','f').reshape(-1,5)
sel=random.Random(445281).sample([i for i,r in enumerate(records) if r[-1]=='GBA'],20)
keys={records[i][0] for i in sel};orig={}
for file in ['part1.geojson','part2.geojson']:
    for line in (raw/file).open('rb'):
        if b'"properties": {' not in line:continue
        # 先筛 ID 字段，再验证组合键。
        if b'"id": "' not in line:continue
        id=line.split(b'"id": "',1)[1].split(b'"',1)[0].decode()
        if id not in {k[5:-3] if k.startswith('ours2') else k[3:-3] for k in keys}:continue
        f=json.loads(line.strip().rstrip(b','));p=f['properties'];key=p['source']+p['id']+p['region']
        if key in keys:orig[key]=s.geometry.shape(f['geometry'])
with (raw/'gba.json').open('rb') as f:
    heights={k:v['height'] for k,v in ijson.kvitems(f,'',use_float=True) if k in keys}
tr=Transformer.from_crs(3857,32650,always_xy=True)
ll=Transformer.from_crs(32650,4326,always_xy=True)
grid=np.fromfile(root/'dem.bin','f').reshape(m['size'][::-1]);err=0; roofs=[]; samples={}
for tile in m['chunks']:
    batch=[]
    for i,z,v,tri,*rings in get(root/('b'+tile+'.json')):
        if i in sel:samples[i]=(z,np.array(v).reshape(-1,2))
        coords=[np.array(r).reshape(-1,3) for r in rings]
        batch.extend(coords); poly=s.Polygon(coords[0][:,:2],[a[:,:2] for a in coords[1:]])
        if records[i][0].startswith('ours2'):roofs.append(poly)
    a=np.concatenate(batch);u,v=((a[:,:2]-m['lo'])/30).T;x=u.astype(int);y=v.astype(int);u-=x;v-=y
    low=grid[y,x]*(1-u-v)+grid[y,x+1]*u+grid[y+1,x]*v
    high=grid[y+1,x+1]*(u+v-1)+grid[y+1,x]*(1-u)+grid[y,x+1]*(1-v)
    err=max(err,float(np.abs(a[:,2]-np.where(u+v<=1,low,high)).max()))
rows=[]
for i in sel:
    key,x,y,h,base,_=records[i];src=s.transform(orig[key],tr.transform,interleaved=False);z,verts=samples[i]
    dist=s.hausdorff_distance(s.extract_unique_points(src),s.multipoints(verts+[ox,oy]));dh=abs(z-base-heights[key]);lon,lat=ll.transform(x+ox,y+oy)
    rows.append([i,key,round(lon,7),round(lat,7),round(heights[key],5),round(z-base,5),round(float(dist),6),round(dh,6)])
with open('shots/sample.csv','w') as out:
    w=csv.writer(out);w.writerow(['序号','源键','经度','纬度','源高m','屋顶减基面m','顶点集误差m','高度差m']);w.writerows(rows)
print('20 栋最大顶点误差、最大高度差、全部墙脚最大贴地差 (m)',max(r[-2] for r in rows),max(r[-1] for r in rows),err,flush=True)
assert len(rows)==20 and max(r[-2] for r in rows)<.01 and max(r[-1] for r in rows)<.001 and err<.01
# 仅用独立于 OSM 的 ours2 面。点沿有车行的路每隔 10 m 采样。
tr=Transformer.from_crs(4326,32650,always_xy=True);points=[]
for e in get(raw/'osm.json')['elements']:
    if e['type']!='way' or e.get('tags',{}).get('highway') not in ['motorway','trunk','primary','secondary','tertiary','residential','unclassified']:continue
    line=s.LineString([tr.transform(q['lon'],q['lat']) for q in e['geometry']]);points.extend(s.line_interpolate_point(line,np.arange(5,line.length,10)))
xy=s.get_coordinates(points)-[ox,oy];tree=s.STRtree(roofs)
# 只在实际有建筑的路段计算，固定样本，不随偏移改变。
xy=xy[tree.query_nearest(s.points(xy),max_distance=60,all_matches=False)[0]]
def rate(dx,dy):return round(100*len(np.unique(tree.query(s.points(xy+[dx,dy]),predicate='within')[0]))/len(xy),3)
scan={f'{x},{y}':rate(x,y) for x in [-50,-10,-5,0,5,10,50] for y in [-50,-10,-5,0,5,10,50] if x*y==0 or abs(x)==abs(y)}
print('道路样点',len(xy),'落入建筑百分比（道路东移,北移 m）',scan)
Path('shots/alignment.json').write_text(json.dumps({'samples':len(xy),'percent':scan,'maxFootError':err},indent=2))
