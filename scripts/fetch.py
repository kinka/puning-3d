"""只下载缺失的源文件；保留快照以便复跑。"""
from pathlib import Path
import subprocess, hashlib, json, time

raw = Path('raw')
raw.mkdir(exist_ok=True)

def get(name, url, query=None, sha=None):
    p = raw/name
    if not p.exists():
        cmd = ['curl','-fsSL','-A','Puning3DLocalStudy/1.0',url,'-o',str(p)+'.partial']
        if query:
            cmd += ['--data-urlencode','data='+query]
        subprocess.run(cmd,check=True)
        Path(str(p)+'.partial').rename(p)
        if query: time.sleep(5)
    if sha:
        with p.open('rb') as f:
            assert hashlib.file_digest(f,'sha256').hexdigest()==sha, name
    if query:
        a=json.loads(p.read_bytes())
        assert a['elements'] and not a.get('remark'), a.get('remark')
    print(name,p.stat().st_size)

api='https://overpass-api.de/api/interpreter'
get('boundary.json', api, '[out:json][timeout:120];(rel(3283325);node(8392818196););out geom;')
get('osm.json', api, '[out:json][timeout:200][bbox:23.09,115.71,23.54,116.36];(way[highway];way[waterway];way[natural=water];rel[natural=water];way[building];node[place];);out geom;')
for e in (115,116):
    tile=f'Copernicus_DSM_COG_10_N23_00_E{e}_00_DEM'
    get(f'{e}.tif',f'https://copernicus-dem-30m.s3.amazonaws.com/{tile}/{tile}.tif')
hf='https://huggingface.co/datasets/'
tile='asiaeast/e115_n25_e120_n20'
get('gba.json',hf+'vitrobot/GBA.LoD1/resolve/main/LoD1/'+tile+'.json',sha='35b6f4ab1f46abac2c5e6c06064d5507eaee6e2aacbcedd336ef07853a3df1bb')
get('part1.geojson',hf+'zhu-xlab/GBA.ODbLPolygon/resolve/main/'+tile+'.geojson',sha='f800c2314f44da8c314c1920147d36f9d00323351adcb90194394db07519d90e')
get('part2.geojson',hf+'vitrobot/GBA.LoD1/resolve/main/Polygon/'+tile+'.geojson',sha='a6dbb30e789f1a23f04a6f6627f48a77b78e5f6e92735ecb7dbd34b2ce6a5efd')
