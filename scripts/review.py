"""先运行 sample 输出打乱的无标签对照图；独立写下判读后再 score。"""
from pathlib import Path
import hashlib, json, csv, sys, shutil
from PIL import Image,ImageDraw,ImageFont
from pyproj import Transformer
from sentinel import np,raw,shape,x0,y1,dates,ndi
from composite import render

first='--first' in sys.argv
folder=Path('review/first' if first else 'review');assets=Path('web/data/observations')
seed=20261228 if first else 20261229

def read_masks():
    inside,patch,gap=[np.load(raw/(key+'.npy')) for key in ['inside','patch','gap']]
    observed=inside&(np.load(raw/'source2019.npy')!=0)&(np.load(raw/'source2026.npy')!=0)
    assert not (patch&gap).any() and not (patch&~observed).any()
    if first:patch=np.load(raw/'first.npy')
    else:
        # 不重用已判读的点；不同点可能同属大斑块，并非空间独立的外部验证。
        rc=np.array(json.loads(Path('review/first/sample.json').read_bytes())['rc'])
        observed[tuple(rc.T)]=False
    return observed,patch,gap

def strata(valid,patch):
    if first:return [(valid&patch,50),(valid&~patch,50)]
    broad=np.load(raw/'first.npy')
    return [(valid&patch,50),(valid&broad&~patch,25),(valid&~broad,50)]

def samples(valid,patch):
    rng=np.random.default_rng(seed)
    ids=np.concatenate([rng.choice(np.flatnonzero(mask),n,replace=False) for mask,n in strata(valid,patch)])
    rng.shuffle(ids)
    return list(zip(*np.unravel_index(ids,shape)))

def digest(mask):return hashlib.sha256(np.packbits(mask).tobytes()).hexdigest()

def sheets(points):
    # 上排 RGB，下排近红外/红/绿。左右各 510 m 见方，中心不盖色。
    cubes=[np.load(raw/f'base{y}.npy',mmap_mode='r') for y in dates]
    font=ImageFont.load_default(size=18)
    for start in range(0,len(points),12):
        page=Image.new('RGB',(4*422,3*446),'#16242e');draw=ImageDraw.Draw(page)
        for i,(r,c) in enumerate(points[start:start+12]):
            x=i%4*422+4;y=i//4*446
            draw.text((x+2,y+2),f'{start+i+1:03}        2019                  2026',font=font,fill='white')
            for j,cube in enumerate(cubes):
                a=np.zeros((4,51,51),dtype='uint16');u,v=max(0,r-25),max(0,c-25);chip=cube[:4,u:r+26,v:c+26]
                a[:,u-r+25:u-r+25+chip.shape[1],v-c+25:v-c+25+chip.shape[2]]=chip
                for k,img in enumerate([a[:3],a[[3,0,1]]]):
                    px=x+208*j;py=y+26+208*k
                    block=render(img.transpose(1,2,0));page.paste(Image.fromarray(block).resize((204,204),Image.Resampling.NEAREST),(px,py))
                    for dx,dy in [(0,1),(0,-1),(1,0),(-1,0)]:
                        draw.line((px+102+dx*8,py+102+dy*8,px+102+dx*17,py+102+dy*17),fill='#ffe52d',width=2)
        page.save(folder/f'pairs-{start//12+1:02}.png')

def sample():
    folder.mkdir(exist_ok=True);valid,patch,_=read_masks();points=samples(valid,patch)
    key=folder/'sample.json';design={'seed':seed,'mask':digest(patch),'valid':digest(valid),'rc':np.array(points).tolist()}
    if key.exists() and json.loads(key.read_bytes())!=design:raise ValueError('候选已变，须另存已有样本和判读，再用新的随机种子独立验证')
    key.write_text(json.dumps(design,indent=1)+'\n');sheets(points)

def score():
    valid,patch,gap=read_masks();points=samples(valid,patch);design=json.loads((folder/'sample.json').read_bytes())
    assert design=={'seed':seed,'mask':digest(patch),'valid':digest(valid),'rc':np.array(points).tolist()}
    labels=list(csv.DictReader((folder/'visual.csv').open()));assert len(labels)==len(points)>=100
    crs=Transformer.from_crs(32650,4326,always_xy=True);matrix=np.zeros((2,2),int)
    with (folder/'points.csv').open('w') as f:
        writer=csv.writer(f,lineterminator='\n');writer.writerow(['id','lon','lat','predicted','visual','reason'])
        for i,((r,c),row) in enumerate(zip(points,labels),1):
            assert int(row['id'])==i and row['reason'] and row['visual'] in ['0','1']
            truth=int(row['visual']);pred=int(patch[r,c]);matrix[pred,truth]+=1
            lon,lat=crs.transform(x0+c*10+5,y1-r*10-5)
            writer.writerow([i,round(lon,7),round(lat,7),pred,truth,row['reason']])
    def ratios(m):
        return [(float(a/b) if b else None) for a,b in zip(m.diagonal(),m.sum(0))]
    ua=matrix.diagonal()/matrix.sum(1);pa=ratios(matrix)
    weighted=np.zeros((2,2));pop=[]
    for mask,n in strata(valid,patch):
        size=int(mask.sum());pop.append(size)
        for (r,c),row in zip(points,labels):
            if mask[r,c]:weighted[int(patch[r,c]),int(row['visual'])]+=size/n
    passed=bool(ua[1]>=.80)
    result=dict(matrix=matrix.tolist(),user=ua.tolist(),producer=pa,areaWeightedProducer=ratios(weighted),areaWeightedUser=ratios(weighted.T),population=pop,passed=passed,mask=digest(patch))
    (folder/'metrics.json').write_text(json.dumps(result,indent=2)+'\n');print(result)
    if first:return
    assets.mkdir(exist_ok=True)
    # 网页中绝不携带未达标的候选掩膜；斑块以 8 邻接计数。
    display=patch if passed else np.zeros_like(patch)
    Image.fromarray(gap.astype('uint8')+2*display.astype('uint8')).convert('L').point([0,128,255]+[0]*253).save(assets/'zones.png',optimize=True)
    for year in dates:shutil.copyfile(raw/f'{year}.webp',assets/f'{year}.webp')
    obs=json.loads((raw/'observations.json').read_bytes())
    stats=dict(approved=passed,bounds=[x0,y1-shape[0]*10,x0+shape[1]*10,y1],gapHa=int(gap.sum())/100,changeHa=int(display.sum())/100,patches=ndi.label(display,np.ones((3,3)))[1],observations=obs)
    if passed:
        labels,_=ndi.label(display,np.ones((3,3)))
        largest=np.bincount(labels.ravel())[1:].argmax()+1
        cells=np.argwhere(labels==largest)
        r,c=cells[((cells-cells.mean(axis=0))**2).sum(axis=1).argmin()]
        stats['example']=[int(x0+10*c+5),int(y1-10*r-5)]
    (assets/'summary.json').write_text(json.dumps(stats,indent=2)+'\n');print(stats)
    sizes=[f.stat().st_size for f in assets.iterdir()];assert max(sizes)<20000000 and sum(sizes)<40000000

if __name__=='__main__':{'sample':sample,'score':score}[sys.argv[1]]()
