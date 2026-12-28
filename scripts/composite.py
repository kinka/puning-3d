"""同季多景按 SCL 去云。选真实光谱而非逐波段拼色；无有效观测不外推。"""
import json
from PIL import Image
from sentinel import raw,cache,shape,dates,bands,city,rasterize,transform,pieces,x0,y1,ndi,np


def render(rgb):
    # 两期统一的反射率拉伸，亮屋顶保留反差。
    return np.uint8(np.clip((np.maximum(rgb.astype('f')-90,0)/3350)**.67*255,0,255))


def compose(year,inside):
    from sentinel import selected
    unique=sorted({date for key,_ in pieces() for date in selected(year,key)})
    out=np.zeros((5,*shape),'uint16');source=np.zeros(shape,'uint8')
    support=np.zeros((4,*shape),'uint8')
    for key,(west,south,east,north) in pieces():
        view=np.s_[(y1-north)//10:(y1-south)//10,(west-x0)//10:(east-x0)//10]
        def read(date,band):return np.load(cache/(date+key+band+'.npy'),mmap_mode='r')
        # SCL 3 云影、8/9 云、10 卷云、11 雪，向外扩一格 20 m。
        names=selected(year,key)
        masks=[];backup=[]
        for date in names:
            scl=read(date,'scl');cloud=(scl==3)|(scl>=8)
            valid=np.isin(scl,[2,4,5,6])&~ndi.maximum_filter(cloud,3)
            masks.append(valid.repeat(2,0).repeat(2,1))
            backup.append(((scl==7)&~ndi.maximum_filter(cloud,3)).repeat(2,0).repeat(2,1))
        for start in range(0,north-south,2000):
            rs=slice(start//10,min(start//10+200,(north-south)//10))
            dest=np.s_[view[0].start+rs.start:view[0].start+rs.stop,view[1]]
            def part(date,b):
                a=read(date,b)
                if b=='swir16':return a[rs.start//2:rs.stop//2].repeat(2,0).repeat(2,1)
                return a[rs]
            cube=np.array([[part(date,b) for b in bands[:-1]] for date in names],dtype='f')
            ok=np.array([mask[rs] for mask in masks]) & (cube>0).all(axis=1)
            # 三个日期的稳健中值代表光谱；等距时取清单靠前的十一月景。
            count=ok.sum(axis=0);total=(cube*ok[:,None]).sum(axis=0)
            if len(names)!=3:raise ValueError('本版选景为三期')
            median=np.where((count==3)[None],total-cube.min(axis=0)-cube.max(axis=0),total/np.maximum(1,count)[None])
            score=np.abs(cube-median[None]).sum(axis=1);score[~ok]=np.inf
            best=score.argmin(axis=0);yy,xx=np.indices(best.shape)
            # 仅供显示：无高置信观测时允许未分类的 SCL 7，不把它计入检测时相。
            spare=np.array([mask[rs] for mask in backup]) & (cube>0).all(axis=1)
            best=np.where(count==0,spare.argmax(axis=0),best)
            usable=(count>0)|spare.any(axis=0)
            chosen=cube[best,:,yy,xx];chosen[~usable]=0
            out[(slice(None),*dest)]=chosen.transpose(2,0,1)
            source[dest]=np.where(usable,np.array([unique.index(d)+1 for d in names])[best],0)
            r,g,b,n,sw=cube.transpose(1,0,2,3)
            ndvi=(n-r)/(n+r+1);water=(g-sw)/(g+sw+1)>.13
            support[(slice(None),*dest)]=[count,((ndvi>.42)&ok).sum(0),((ndvi<.22)&(b>600)&ok).sum(0),(water&ok).sum(0)]
    stats={name:int(((source==i)&inside).sum()) for i,name in enumerate(['noData',*unique])}
    print(year,stats,'市域有效次数分布',np.bincount(support[0,inside]),flush=True)
    np.save(raw/f'base{year}.npy',out);np.save(raw/f'support{year}.npy',support);np.save(raw/f'source{year}.npy',source)
    rgb=render(out[:3].transpose(1,2,0));rgb[~ndi.maximum_filter(inside,5)]=0
    im=Image.fromarray(rgb);im.save(raw/f'{year}.webp',quality=92,method=5)
    im.thumbnail((1350,1100));im.save(raw/f'overview{year}.jpg',quality=94)
    return stats

if __name__=='__main__':
    inside=rasterize([(city,1)],out_shape=shape,transform=transform).astype(bool);np.save(raw/'inside.npy',inside)
    info={y:compose(y,inside) for y in dates}
    (raw/'observations.json').write_text(json.dumps(info,indent=2))
