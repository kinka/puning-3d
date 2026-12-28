"""生成待审核候选，只有通过独立的目视记录门槛后才导入网页。"""
import json
from pathlib import Path
import numpy as np
from scipy import ndimage as ndi
from rasterio.warp import reproject, Resampling
from sentinel import shape,transform,project,x0,y1,raw,rasterize,shp,rio

web=Path('web/data')
model=json.loads((web/'model.json').read_bytes())

def window(a,n):return ndi.uniform_filter(a.astype('f'),size=n,mode='constant')

def objects(a,least):
    lab,_=ndi.label(a,np.ones((3,3)))
    keep=np.bincount(lab.ravel())>=least;keep[0]=False
    return keep[lab],int(keep.sum())

def coverage():
    # 按基准实际墙环含内院栅格化；2.5 m 子像元近似求 10 m 格内占比。
    def polygons():
        for key in model['chunks']:
            for _,_,_,_,*walls in json.loads((web/f'b{key}.json').read_bytes()):
                rings=[np.reshape(r,(-1,3))[:,:2]+model['origin'] for r in walls]
                yield shp.Polygon(rings[0],rings[1:]),1
    grid=rasterize(polygons(),out_shape=tuple(s*4 for s in shape),transform=transform*rio.Affine.scale(.25),dtype='uint8')
    return grid.reshape(shape[0],4,shape[1],4).sum((1,3),dtype='uint8')

def references():
    if not (raw/'foot.npy').exists():np.save(raw/'foot.npy',coverage())
    foot=np.load(raw/'foot.npy')/np.float32(16)
    with rio.open(raw/'ghsl-2020.tif') as src:
        ghsl=np.zeros(shape,'float32')
        reproject(rio.band(src,1),ghsl,dst_transform=transform,dst_crs='EPSG:32650',resampling=Resampling.nearest,dst_nodata=0)
    dem=np.fromfile(web/'dem.bin','f').reshape(model['size'][::-1]);level=np.zeros(shape,'f')
    a,b=np.add(model['lo'],model['origin'])
    reproject(dem,level,src_transform=rio.Affine(30,0,a-15,0,30,b-15),src_crs='EPSG:32650',dst_transform=transform,dst_crs='EPSG:32650',resampling=Resampling.bilinear)
    return foot,ghsl,level

def features(year):
    r,g,b,n,s=np.load(raw/f'base{year}.npy').astype('f')
    count,veg,hard,water=np.load(raw/f'support{year}.npy')
    ndvi=(n-r)/(n+r+1); mndwi=(g-s)/(g+s+1); ndbi=(s-n)/(s+n+1)
    built=(ndvi<.24)&(mndwi<.04)&(b>500)&(r>520)&(b>r*.63)&(ndbi>-.27)&(water==0)&(count>=2)
    return dict(blue=b,red=r,green=g,ndvi=ndvi,ndbi=ndbi,wet=mndwi,built=built,hard=hard,water=water,veg=veg,count=count)

def core():
    a,b,c,d=json.loads(Path('scripts/village.json').read_bytes())['areas_wgs84'][0]
    west,south=project(a+(c-a)*.36,b);east,north=project(a+(c-a)*.66,d)
    return np.s_[round((y1-north)/10):round((y1-south)/10),round((west-x0)/10):round((east-x0)/10)]

def detect():
    inside=np.load(raw/'inside.npy');foot,ghsl,level=references()
    old=features(2019);new=features(2026)
    # 老村缺口是区域提示，不把整片当作建筑占地。
    built=old['built'];urban=window(built,7)>.56
    sparse=(window(foot,9)<.075)&(foot<.1)
    gap=inside & sparse & urban & ((ghsl>=1500)|((window(built,9)>.72)&(ghsl>500))) & (old['water']==0) & (old['count']>=2)
    gap,_=objects(ndi.binary_opening(gap,iterations=1),40)
    q=core();print('前洋核心 ha',gap[q].size/100,'覆盖',foot[q].sum()/100,'缺口',gap[q].sum()/100)
    # 多日植被转为低植被指数、稳定且中性至偏蓝的亮屋面。严格排除旧建成信号。
    prior=(old['veg']>=2)&(old['ndvi']>.45)&(old['hard']==0)&(old['water']==0)
    neutral=(new['blue']>.80*new['red'])&(new['blue']>.82*new['green'])
    roof=new['built']&neutral&(new['ndvi']<.18)&(new['blue']>950)&(new['hard']>=2)&(new['veg']==0)
    slope=np.hypot(*np.gradient(level,10))
    exclude=(ndi.maximum_filter(gap|built|(foot>.1),3)>0)|(ghsl>2100)|(slope>.14)|(level>180)
    candidate=inside&prior&roof&~exclude&(new['blue']-old['blue']>480)&(new['ndbi']-old['ndbi']>.02)
    # 过滤孤立边缘、窄路及小噪点，只留成片候选。不开闭填空，不扩张到排除区。
    patch,n=objects(candidate&(window(candidate,5)>=.32),12)
    np.save(raw/'first.npy',patch)
    # 首轮灰色场坪/棚膜误报集中；要求同片内存在明显亮屋面证据。
    labels,_=ndi.label(patch,np.ones((3,3)))
    values=new['blue'][patch]; ids=labels[patch]
    bright=np.zeros(n+1,bool)
    for j in range(1,n+1):bright[j]=np.percentile(values[ids==j],90)>=2250
    print('首轮斑块',n,'面积',patch.sum()/100)
    patch=bright[labels];n=int(bright.sum())
    assert not (patch&gap).any()
    print('初选像元',candidate.sum(),'缺口 ha',gap.sum()/100,'新增候选 ha',patch.sum()/100,'斑块数',n,'前洋核心新增',patch[q].sum())
    np.save(raw/'patch.npy',patch);np.save(raw/'gap.npy',gap)

if __name__=='__main__':detect()
