"""在项目根目录运行，--pilot 只做麒麟镇。坐标均为东、北、海拔（米）。"""
import sys,json, math, collections
from pathlib import Path
import numpy as np, shapely as s, rasterio, mapbox_earcut as ear
from shapely.ops import polygonize
from pyproj import Transformer
from rasterio.warp import reproject,Resampling
from rasterio.transform import Affine
from scipy.ndimage import gaussian_filter

pilot='--pilot' in sys.argv
out=Path('web/pilot' if pilot else 'web/data');out.mkdir(exist_ok=True)
raw=Path('raw')
def save(file,data): (out/file).write_text(json.dumps(data,separators=(',',':'),ensure_ascii=False,allow_nan=False))
def read(name): return json.loads((raw/name).read_bytes())
geo=Transformer.from_crs(4326,32650,always_xy=True).transform
merc=Transformer.from_crs(3857,32650,always_xy=True).transform
origin=np.array([402000.,2580000.])
def xy(nodes):
    a=np.array([(n['lon'],n['lat']) for n in nodes if n]);return np.stack(geo(*a.T),axis=1)-origin

def relation(e):
    def rings(role):
        lines=[s.LineString(xy(m['geometry'])) for m in e['members'] if m['type']=='way' and m['role']==role and m.get('geometry')]
        return s.union_all(list(polygonize(lines)))
    return rings('outer').difference(rings('inner'))

def parts(g,kind='Polygon'):
    if g.is_empty: return
    if g.geom_type==kind: yield g
    elif hasattr(g,'geoms'):
        for p in g.geoms: yield from parts(p,kind)

def rings(p): return [p.exterior,*p.interiors]
def triangulate(p):
    a=[np.asarray(r.coords)[:-1,:2] for r in rings(p)]
    v=np.concatenate(a); idx=ear.triangulate_float64(v,np.cumsum(list(map(len,a)),dtype='uint32'))
    return v,idx.reshape(-1,3)

rel=next(e for e in read('boundary.json')['elements'] if e['id']==3283325)
assert rel['tags']['division_code']=='445281'
city=relation(rel);assert 1400e6<city.area<1800e6 and city.is_valid
osm=read('osm.json')['elements']
nodes={e['id']:xy([e])[0] for e in osm if e['type']=='node'}
q=nodes[8392818196]
area=city.intersection(s.box(*(q-2400),*(q+2400))) if pilot else city
s.prepare(area)
step=30; tile=3840
bounds=np.array(area.bounds).reshape(2,2)
lo=np.floor(bounds[0]/tile).astype(int)*tile;hi=np.ceil(bounds[1]/tile).astype(int)*tile
nx,ny=(hi-lo)//step+1
grid=np.full((ny,nx),-9999,np.float32)
for e in [115,116]:
    with rasterio.open(raw/f'{e}.tif') as src:
        reproject(rasterio.band(src,1),grid,dst_transform=Affine(step,0,origin[0]+lo[0]-15,0,step,origin[1]+lo[1]-15),dst_crs='EPSG:32650',resampling=Resampling.bilinear,init_dest_nodata=False)
assert grid.min()>-100
# 轻度低通抑制 DSM 屋顶造成的毛刺；渲染与贴地使用同一份网格。
grid=gaussian_filter(grid,0.85);grid.tofile(out/'dem.bin')
def ground(pt):
    uv=(np.asarray(pt)-lo)/step; ij=np.floor(uv).astype(int); i,j=ij.T
    a,b=(uv-ij).T
    k=np.maximum(a+b-1,0)
    return (1-a-b+k)*grid[j,i]+(a-k)*grid[j,i+1]+(b-k)*grid[j+1,i]+k*grid[j+1,i+1]

def clip(g):
    if not s.intersects(area,g): return s.GeometryCollection()
    if not g.is_valid: g=s.make_valid(g)
    return g if s.contains(area,g) else g.intersection(area)

# 保留市界完整内格；相交的边缘三角形单独裁剪。
terrain=[]; blocks=[]
for x in range(lo[0],hi[0],tile):
    for y in range(lo[1],hi[1],tile):
        box=s.box(x,y,x+tile,y+tile)
        if not area.intersects(box):continue
        yy,xx=np.mgrid[y:y+tile:step,x:x+tile:step]; xx=xx.ravel();yy=yy.ravel()
        cells=s.box(xx,yy,xx+step,yy+step)
        inside=s.contains(area,cells); fringe=s.intersects(area,cells)&~inside
        mask=np.packbits(inside,bitorder='little'); extras=[]
        for u,v in zip(xx[fringe],yy[fringe]):
            for a,b,d in [(u,v,step),(u+step,v+step,-step)]:
                for p in parts(clip(s.Polygon([(a,b),(a+d,b),(a,b+d)]))):
                    verts,tri=triangulate(p);extras.extend(verts[tri].reshape(-1,2))
        terrain.append(dict(x=int(x),y=int(y),extra=len(extras),paint=[]));blocks.append(box)
        with (out/'terrain.bin').open('wb' if len(terrain)==1 else 'ab') as f:
            mask.tofile(f); np.array(extras,'f').tofile(f)
index=s.STRtree(blocks)
counts=collections.Counter(); roads=[]

def paint(g,style):
    for i in index.query(g,predicate='intersects'):
        t=terrain[i]; t['paint'].append([style,*[np.round(np.asarray(r.coords)-[t['x'],t['y']],2).ravel().tolist() for r in (rings(g) if style==0 else [g])]])

for e in osm:
    tag=e.get('tags',{})
    if e['type']=='node' or 'building' in tag:continue
    if e['type']=='relation': g=relation(e)
    else:
        a=xy(e['geometry']);g=s.LineString(a)
        if (tag.get('natural')=='water' or tag.get('waterway')=='riverbank') and g.is_ring:g=s.Polygon(a)
    g=clip(g)
    if g.is_empty:continue
    if 'highway' in tag:
        h=tag['highway'].split('_')[0];style=4 if h in ['trunk','motorway','primary'] else 5 if h in ['secondary','tertiary'] else 6
        for r in parts(g,'LineString'):
            paint(r,style);roads.append(r);counts['roads']+=1
    else:
        for p in parts(g):paint(p,0);counts['waterAreas']+=1
        for r in parts(g,'LineString'):
            paint(r,1 if tag.get('waterway')=='river' else 2 if tag.get('waterway')=='canal' else 3);counts['waterLines']+=1

height=read('height.json'); lines=(raw/'subset.jsonl').read_bytes().splitlines()
polys=s.transform(s.from_geojson(lines),lambda v:np.stack(merc(*v.T),axis=1)-origin)
features=[]; known=set(); cover=[]
for i in np.flatnonzero(s.intersects(area,polys)):
    p=json.loads(lines[i])['properties'];k=p['source']+str(p['id'])+p['region'];h=height[k]
    if p['source']=='osm': known.add(int(p['id']))
    for j,poly in enumerate(parts(clip(polys[i]))):
        if not poly.area:continue
        features.append((k,poly,h,'GBA'));cover.append(poly);counts[p['source']]+=1
# 当前 OSM 新增轮廓：既不重复使用相同 ID，也不把大面积重合的轮廓再拉伸一次。
tree=s.STRtree(cover)
for e in osm:
    t=e.get('tags',{})
    if e['type']!='way' or 'building' not in t or e['id'] in known or t['building']=='no':continue
    a=xy(e['geometry'])
    if len(a)<4 or not np.array_equal(a[0],a[-1]):continue
    for p in parts(clip(s.Polygon(a))):
        overlaps=[cover[i] for i in tree.query(p,predicate='intersects')]
        if any(p.intersection(o).area>.5*min(p.area,o.area) for o in overlaps):counts['duplicate']+=1;continue
        try:h=float(t['height'].rstrip(' m'));src='OSM'
        except (ValueError,KeyError):
            try:h=float(t['building:levels'])*3;src='层数推断'
            except (ValueError,KeyError):h=6;src='示意'
        if h<=0:continue
        features.append(('way'+str(e['id']),p,h,src));counts[src]+=1

# 每栋屋顶水平，取外环及内环穿过网格边线/对角线的全部折点。
# 避免仅在角点取高导致坡地墙脚离地。
def wall(r):
    xy=np.array(r.coords); d=np.diff(xy,axis=0); uv=(xy-lo)/step
    axes=np.c_[uv,uv.sum(axis=1)]; cuts=[]
    for i,(a,b) in enumerate(zip(axes,axes[1:])):
        fr=[0.]
        for l,u in zip(a,b):
            for j in range(math.floor(min(l,u))+1,math.ceil(max(l,u))):fr.append((j-l)/(u-l))
        cuts.extend(xy[i]+np.array(sorted(set(fr)))[:,None]*d[i])
    return np.c_[cuts,ground(cuts)]

chunks=collections.defaultdict(list); points=[]; audit=[]
for k,p,h,src in features:
    assert 0<h<1000,(k,h)
    p=s.orient_polygons(p);c=np.array(p.centroid.coords[0]);v,tri=triangulate(p)
    assert len(tri),k
    w=[wall(r) for r in rings(p)];base=max(a[:,2].max() for a in w)
    # 大轮廓内部也可能存在抬高的 DSM 顶点。
    if max(np.ptp(v,axis=0))>step:
        x0,y0,x1,y1=p.bounds
        gy,gx=np.mgrid[math.ceil(y0/step)*step:y1:step,math.ceil(x0/step)*step:x1:step];hit=s.contains_xy(p,gx,gy)
        if hit.any():base=max(base,ground(np.c_[gx[hit],gy[hit]]).max())
    bid=len(points);points.append([*c,base+h,h,p.area]);audit.append([k,*c,h,base,src]);
    chunk='_'.join(map(str,np.floor(c/1920).astype(int)))
    chunks[chunk].append([bid,round(base+h,3),np.round(v,3).ravel().tolist(),tri.ravel().tolist(),*[np.round(r,3).ravel().tolist() for r in w]])

for key,rows in chunks.items():save('b'+key+'.json',rows)
np.asarray(points,'f').tofile(out/'points.bin');save('records.json',audit)
places={name:[*nodes[i],float(ground(nodes[i])),dist] for name,i,dist in [('urban',8392818193,920),('qilin',8392818196,1200)] if area.contains(s.Point(nodes[i]))}
village=json.loads(Path('scripts/village.json').read_text());vxy=np.array(geo(*village['center_wgs84']))-origin
if area.contains(s.Point(vxy)):places['qianyang']=[*map(float,vxy),float(ground(vxy)),village['distance']]
places['city']=[*bounds.mean(axis=0),0,8500 if pilot else 92500]
meta=dict(places=places,origin=origin.tolist(),lo=lo.tolist(),size=[int(nx),int(ny)],terrain=terrain,stats=counts,area=area.area/1e6,count=len(points),illustrative=[i for i,r in enumerate(audit) if r[-1]=='示意'],chunks={k:len(v) for k,v in chunks.items()},pilot=pilot)
save('model.json',meta)
print('麒麟试区' if pilot else '全市',meta['area'],'km²',counts,'建筑',len(points),'块',len(chunks),'地形块',len(terrain),places,flush=True)
