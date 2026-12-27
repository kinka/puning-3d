# 数据与复跑说明

采集日：2026-12-27。原件及中间数据保存在 `raw/`，离线浏览只读 `web/`，无在线底图、在线字体或外部 JS。GBA 部分数据为非商业许可（CC BY-NC 4.0），本项目仅作非商业展示；再使用时请分别遵守下列各数据源的许可。

## 数据清单与下载命令

- **界线、地名、道路、水系和补充建筑**：© OpenStreetMap contributors，[ODbL 1.0](https://www.openstreetmap.org/copyright)。两份输出的 `timestamp_osm_base` 为 2026-12-27T15:37:36Z，不代表实际建造年份。`raw/boundary.json` 为 relation 3283325 / division_code 445281 和麒麟镇节点 8392818196。`raw/osm.json` 是略大于真实外框的 highways、waterways、natural=water 面与关系、building ways、place 节点。城区 8392818193，后山村 2065804576。下载：`.venv/bin/python scripts/fetch.py`，脚本按顺序向 https://overpass-api.de/api/interpreter 发送两条 POST（完整 QL 见脚本，间隔 5 秒，不含个人标识）。更新 OSM 会改变计数，重现本次以本地快照为准。
- **高程**：[Copernicus DEM GLO-30](https://registry.opendata.aws/copernicus-dem/)，主采集期 2011–2015，局部有填补，非 2026 实测。ESA Copernicus DEM 免费许可，保留声明：Contains modified Copernicus DEM data (2026). © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. 见 [Copernicus DEM 产品和许可](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM)。`scripts/fetch.py` 中循环取 `https://copernicus-dem-30m.s3.amazonaws.com/{tile}/{tile}.tif`，tile 是 `Copernicus_DSM_COG_10_N23_00_E115_00_DEM` 和 E116 对应项。各 3600²，EPSG:4326、正高米（EGM2008）；是表面高程，不是去楼去树的裸地。
- **建筑**：Zhu, Chen, Zhang, Shi & Wang (2025), [GlobalBuildingAtlas](https://doi.org/10.5194/essd-17-6647-2025)，主要对应约 2019，异源异时。`scripts/fetch.py` 下载 [Part I](https://huggingface.co/datasets/zhu-xlab/GBA.ODbLPolygon) ODbL 轮廓、[Part II](https://huggingface.co/datasets/vitrobot/GBA.LoD1) [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 轮廓和 LoD1 高度。唯一瓦片 `asiaeast/e115_n25_e120_n20`。原始轮廓 EPSG:3857，`part1.geojson` 31,804,387 B、`part2.geojson` 1,213,579,473 B；`gba.json` 175,522,903 B，三份均按 HF LFS SHA-256 校验。`scripts/extract.py` 批量筛 bbox，按官方 `source + id + region` 拼接键，132,846 个外框键全部关联高度（米）。不使用 var 作为精度保证。屋顶色深随高度增强，颜色不代表屋顶材质。仅补入未重复且有效的当前 OSM 闭合建筑 way，缺高 462 个按 6 m 示意，可独立关闭。
- **年代**：European Commission, Joint Research Centre，GHS-BUILT-S R2023A V1.0，[AWS 官方登记](https://registry.opendata.aws/ghs-built-s/)，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。1980、1990、2000、2010、2020，World Mollweide ESRI:54009，100 m，值为格内建成表面 m²，历期本身含遥感估算和时间插值。下载：`.venv/bin/python scripts/history.py`，对 `https://jrc-ghsl.s3.eu-central-1.amazonaws.com/ghs-built-s/r2023a/54009/100m/{Y}/GHS_BUILT_S_E{Y}_GLOBE_R2023A_54009_100_V1_0.tif` 用 GDAL `/vsicurl/` 按范围取原像素，不下载全球整图；五个裁窗 `raw/ghsl-{Y}.tif` 均为 508 行 × 502 列，保留原仿射与 CRS，所有质心有效。衍生规则见 REPORT.md。
- 前洋村位置仅作文本核对：[普宁市行政区划](https://zh.wikipedia.org/wiki/普宁市行政区划)、[后山村邮编地名页](https://www.azcodepostal.com/chn/place-guangdong-jieyang-puning-qilin-houshan/)。未将这些网页坐标导入模型，未采用 GCJ-02 或 BD-09。
- JS 使用 Three.js 0.174.0（MIT，`web/three.LICENSE`），浏览器驱动 Playwright Core、PNG 像素检查 pngjs 仅供验收。Python 依赖锁在 `requirements.txt`，Node 锁在 `package-lock.json`。

## 在项目根目录复跑

已有数据直接 `./serve.sh`，Node 22，Chrome 支持 WebGL2；服务只绑定 127.0.0.1。重建才需要以下命令（已有原始缓存会复用，缺件才下载；从原始数据重算时保持同一套快照）。

```sh
mkdir -p raw web/data shots
export UV_CACHE_DIR="$PWD/.uv-cache" TMPDIR="$PWD/raw"
uv venv --python 3.12 .venv
uv pip install -r requirements.txt
npm ci --cache .npm --no-audit --no-fund
cp node_modules/three/build/three.module.js node_modules/three/build/three.core.js web/
cp node_modules/three/LICENSE web/three.LICENSE
.venv/bin/python scripts/fetch.py
.venv/bin/python scripts/extract.py
.venv/bin/python scripts/build.py --pilot  # /?pilot 为麒麟镇 4.8 km 样窗
.venv/bin/python scripts/build.py
.venv/bin/python scripts/audit.py
.venv/bin/python scripts/history.py
node scripts/verify.mjs
```

`build.py` 统一投影 EPSG:32650，减去东 402000、北 2580000 m 局部原点；XYZ 向东、北、上，垂直倍率 1。道路与水系源几何裁界后在地形分块上绘入独立通道；线宽按道路级别、水道类别符号化，缩放时设最小像素宽，不是实测宽度。`web/data/model.json` 含地形块、线面、统计和机位；`dem.bin` 浮点格网、`terrain.bin` 内格掩码及边缘三角形；`points.bin` 每栋 5 个 float32（质心 XY、顶高、建筑高、面积），`records.json` 记录源键、质心、建筑高、基面和来源。`b*.json` 为近景屋面三角索引与贴地墙环。`epoch.bin` 按相同序号存首次达到期 0–4，255 未达，`years.json` 为同序汇总。修改建筑数据后应同步重建年代和抽检。