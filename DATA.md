# 数据与复跑说明

采集日：2026-12-27。原件及中间数据保存在 `raw/`，离线浏览只读 `web/`，无在线底图、在线字体或外部 JS。GBA 部分数据为非商业许可（CC BY-NC 4.0），本项目仅作非商业展示；再使用时请分别遵守下列各数据源的许可。

## 数据清单与下载命令

- **界线、地名、道路、水系和补充建筑**：© OpenStreetMap contributors，[ODbL 1.0](https://www.openstreetmap.org/copyright)。两份输出的 `timestamp_osm_base` 为 2026-12-27T15:37:36Z，不代表实际建造年份。`raw/boundary.json` 为 relation 3283325 / division_code 445281 和麒麟镇节点 8392818196。`raw/osm.json` 是略大于真实外框的 highways、waterways、natural=water 面与关系、building ways、place 节点。城区 8392818193，后山村 2065804576。下载：`.venv/bin/python scripts/fetch.py`，脚本按顺序向 https://overpass-api.de/api/interpreter 发送两条 POST（完整 QL 见脚本，间隔 5 秒，不含个人标识）。更新 OSM 会改变计数，重现本次以本地快照为准。
- **高程**：[Copernicus DEM GLO-30](https://registry.opendata.aws/copernicus-dem/)，主采集期 2011–2015，局部有填补，非 2026 实测。ESA Copernicus DEM 免费许可，保留声明：Contains modified Copernicus DEM data (2026). © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. 见 [Copernicus DEM 产品和许可](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM)。`scripts/fetch.py` 中循环取 `https://copernicus-dem-30m.s3.amazonaws.com/{tile}/{tile}.tif`，tile 是 `Copernicus_DSM_COG_10_N23_00_E115_00_DEM` 和 E116 对应项。各 3600²，EPSG:4326、正高米（EGM2008）；是表面高程，不是去楼去树的裸地。
- **建筑**：Zhu, Chen, Zhang, Shi & Wang (2025), [GlobalBuildingAtlas](https://doi.org/10.5194/essd-17-6647-2025)，主要对应约 2019，异源异时。`scripts/fetch.py` 下载 [Part I](https://huggingface.co/datasets/zhu-xlab/GBA.ODbLPolygon) ODbL 轮廓、[Part II](https://huggingface.co/datasets/vitrobot/GBA.LoD1) [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 轮廓和 LoD1 高度。唯一瓦片 `asiaeast/e115_n25_e120_n20`。原始轮廓 EPSG:3857，`part1.geojson` 31,804,387 B、`part2.geojson` 1,213,579,473 B；`gba.json` 175,522,903 B，三份均按 HF LFS SHA-256 校验。`scripts/extract.py` 批量筛 bbox，按官方 `source + id + region` 拼接键，132,846 个外框键全部关联高度（米）。不使用 var 作为精度保证。屋顶色深随高度增强，颜色不代表屋顶材质。仅补入未重复且有效的当前 OSM 闭合建筑 way，缺高 462 个按 6 m 示意，可独立关闭。
- **年代**：European Commission, Joint Research Centre，GHS-BUILT-S R2023A V1.0，[AWS 官方登记](https://registry.opendata.aws/ghs-built-s/)，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。1980、1990、2000、2010、2020，World Mollweide ESRI:54009，100 m，值为格内建成表面 m²，历期本身含遥感估算和时间插值。下载：`.venv/bin/python scripts/history.py`，对 `https://jrc-ghsl.s3.eu-central-1.amazonaws.com/ghs-built-s/r2023a/54009/100m/{Y}/GHS_BUILT_S_E{Y}_GLOBE_R2023A_54009_100_V1_0.tif` 用 GDAL `/vsicurl/` 按范围取原像素，不下载全球整图；五个裁窗 `raw/ghsl-{Y}.tif` 均为 508 行 × 502 列，保留原仿射与 CRS，所有质心有效。衍生规则见 REPORT.md。
- 前洋村位置仅作文本核对：[普宁市行政区划](https://zh.wikipedia.org/wiki/普宁市行政区划)、[后山村邮编地名页](https://www.azcodepostal.com/chn/place-guangdong-jieyang-puning-qilin-houshan/)。未将这些网页坐标导入模型，未采用 GCJ-02 或 BD-09。
- JS 使用 Three.js 0.174.0（MIT，`web/three.LICENSE`），浏览器驱动 Playwright Core、PNG 像素检查 pngjs 仅供验收。Python 依赖锁在 `requirements.txt`，Node 锁在 `package-lock.json`。

## 二期观测与派生数据（2026-12-28）

**Contains modified Copernicus Sentinel data (2019, 2026)**。ESA / EU Copernicus Sentinel-2 MSI L2A 正射地表反射率，[Copernicus 开放使用条款](https://dataspace.copernicus.eu/terms-and-conditions)，[AWS Sentinel-2 COG](https://registry.opendata.aws/sentinel-2-l2a-cogs/)，经 [Earth Search STAC](https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a) 查询。加工包括去云、合成、统一拉伸、裁剪、分类和判读图板；并非官方变化产品。GBA 的非商业许可仍适用于组合成果。

**查询与下载**：`scripts/sentinel.py` 中 `catalogue()` 对 2019、2026 分别查询 `sentinel-2-l2a`，bbox `115.72,23.09,116.36,23.54`，当年 09-01 至 12-27 UTC，返回 190 和 121 条（含重处理版本）。复跑默认使用已固定 [18 个景号及逐波段 COG URL](scripts/scenes.json)，不重选版本。用 `.venv/bin/python scripts/sentinel.py fetch` 通过 `/vsicurl/` 请求窗口，最多 3 个并发任务，失败退避，本地 `raw/s2/` 缓存。MGRS 覆盖存在重叠：将真实市界沿 E405000 / N2595000 分片消重后，西北分片无市内像元；50QLL、50QML、50QMM 足以覆盖，不再重复取 50QLM。

| 年 | 实际参与真彩合成日期 → 市域像元数 |
|---|---|
| 2019 | 10-04 → 506,914；11-08 → 13,341,068；11-18 → 2,291,971 |
| 2026 | 10-07 → 1,879,368；11-01 → 8,960,156；11-11 → 461,687；11-21 → 4,838,742 |

每个分区每年 3 景。RGB B04/B03/B02、NIR B08 为 10 m；B11、SCL 为 20 m，按最近邻对应到 10 m，不增加真实分辨率。使用 `earthsearch:boa_offset_applied=true` 的已校正 COG，DN 约为反射率 × 10000，不重复减 1000。SCL 排除云影 3、云及卷云 8–10、雪 11，并向外扩一格；0、1 无效。优先 2/4/5/6 且五波段均有效，取与波段中值光谱 L1 距离最近的**同日实测像元**，两景等距按清单优先。没有可靠观测时只为显示保留避开云及阴影缓冲的 SCL 7 未分类像元（2019 年 53,270 格、2026 年 1,221 格），不纳入变化证据。两期各覆盖 16,139,953 个市内格心，未用跨年补洞；不保证消除所有薄雾、阴影或农时差异。两期相同 RGB 拉伸，WebP 只用于展示，判读与检测使用合成前后未压缩值。

EPSG:32650，左上角 (369000,2603000)，10 m × 10 m，6500 列 × 4900 行，原点与地形一致。`raw/source{年}.npy` 的正整数按该年实际日期升序从 1 编号；`raw/support{年}.npy` 为可用、植被、硬质、水体观测次数。`web/data/observations/` 下两个 WebP、`zones.png`（0 空、128 旧建成缺口、255 已达标新增候选）、`summary.json`（绝对边界、取用日期、统计与最大斑块示例点），共 12,593,592 B。影像和专题数据按开关和对比侧延迟读取；默认基准不下载它们。每格 0.01 公顷，平面统计，不计算为体块。

## 三期本地派生与出处（2026-12-28）

- `.venv/bin/python scripts/compact.py` 以已提交的 `dem.bin`、`terrain.bin`、`model.json`、`points.bin` 和两期 WebP 为输入，不重新联网。`grid.bin`：保留市界内完整格、裁边三角顶点及三格邻域，其余清零，厘米取整后先行再列差分、little-endian int32、gzip；浏览器 DecompressionStream 解压、累加还原。只供现有裁界网格，不是新的市外 DEM。`centres.bin`：原点表每行前四个 float32 原序 gzip，面积、源键不在首屏传输。原数据仍供脚本审计。
- `2019-small.webp`、`2026-small.webp` 为原合成图 Lanczos 缩至 2048×1544 的显示副本（约 32 m/像素），不得拿来重算统计。`zones.png`、原图、日期、口径未改；新版观测目录 13,678,184 B。`web/preview.webp` 来自本地 Chrome 1200×630 城区基准地图，隐藏界面，WebP 质量 90；仅用于分享和静态回退。`share/qianyang.mp4` 用现有场景，继承原数据署名与非商业条件。
- `web/notes.js` 的历史小注按十年分组，不是切片同年事件或判定建筑年代的依据。仅采用事实摘要和原文链接，无外部图、音频或页面嵌入。

| 历史切片 | 事件与两处核对依据 |
|---|---|
| 1980 | 1983 年批准将普宁县划归汕头市管辖：[国函字〔1983〕269 号，第 2 条](https://www.gdwc.gov.cn/uploadfiles/file/20170103/20170103092444_3521.pdf#page=900)；[汕头市档案馆](https://daj.shantou.gov.cn/daj/zdlyxx/202304/8011fe4bb3f346b98ef9d5ff18b0201c.shtml)（区分 1983 年批准和 1984 年 1 月管辖）。 |
| 1990 | 1993 年普宁撤县设市：[揭阳历史沿革](https://rc.jieyang.gov.cn/front/zjjy3.jsp)；[汕尾民政区划变动资料](https://www.shanwei.gov.cn/swmz/zwgk/0700/0701/content/post_1146631.html)。 |
| 2000 | 2006 年普宁英歌入选首批国家级非遗名录：[国务院名录第 111 项](https://zwgk.mct.gov.cn/zfxxgkml/fwzwhyc/202012/t20201206_916788.html)；[中国税务报](https://guangdong.chinatax.gov.cn/gdsw/jysw_swxw/2025-01/20/content_dfb11704634d4629b0ddb8305d68bc0c.shtml)。 |
| 2010 | 2013 年厦深铁路通车，普宁通火车：[新华网／人民网](https://finance.people.com.cn/n/2013/1228/c70846-23967044.html)；[同期通车报道](https://news.sina.com.cn/o/2013-12-28/052129104849.shtml)。 |
| 2020 | 2024 年春节普宁英歌在伦敦演出：[新华网](https://www.news.cn/photo/20240211/82c5d9d1e8c042ff92decb164c7a8172/c.html)；[工人日报／央视网](https://news.cctv.com/2024/06/08/ARTIz8wOENZ2xHUhAZMXqJxC240608.shtml)。 |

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
# 二期依赖上一期的市界、GHSL 2020 窗口和 web/data 基准块
.venv/bin/python scripts/sentinel.py fetch
.venv/bin/python scripts/composite.py
.venv/bin/python scripts/patches.py
.venv/bin/python scripts/review.py sample --first
.venv/bin/python scripts/review.py score --first
.venv/bin/python scripts/review.py sample
.venv/bin/python scripts/review.py score
.venv/bin/python scripts/compact.py
node scripts/verify.mjs
node scripts/film.mjs  # 可选，安装有 ffmpeg、ffprobe 时重做影片和抽帧
```

只验收已提交版本无需下载遥感数据。新克隆先 `mkdir -p raw`、`npm ci --cache .npm --no-audit --no-fund`，确保本机装有 Google Chrome。复跑以相同源快照为准，`scripts/review.py sample` 根据种子重建图板，`score` 读取已独立填写的 `visual.csv`，**不能自动产生目视标签**。若源几何更新，需另存旧缓存、重新栅格化 `raw/foot.npy`；若样本或候选掩膜哈希不符，脚本中止，应另存原判读并重新抽样、逐点判读，不得套用旧标签。

`build.py` 统一投影 EPSG:32650，减去东 402000、北 2580000 m 局部原点；XYZ 向东、北、上，垂直倍率 1。道路与水系源几何裁界后在地形分块上绘入独立通道；线宽按道路级别、水道类别符号化，缩放时设最小像素宽，不是实测宽度。`web/data/model.json` 含地形块、线面、统计和机位；`dem.bin` 浮点格网、`terrain.bin` 内格掩码及边缘三角形；`points.bin` 每栋 5 个 float32（质心 XY、顶高、建筑高、面积），`records.json` 记录源键、质心、建筑高、基面和来源。`b*.json` 为近景屋面三角索引与贴地墙环。`epoch.bin` 按相同序号存首次达到期 0–4，255 未达，`years.json` 为同序汇总。修改建筑数据后应同步重建年代和抽检。