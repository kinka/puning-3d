# 普宁 · 三维城市图集

广东省普宁市全市域的交互式三维模型，含地形、道路、水系和 69,178 个建筑体块，可对比 1980–2020 年每十年的推断切片。

**在线浏览：https://kinka.github.io/puning-3d/** （建议用电脑版 Chrome）

![普宁城区 1980 / 2020 对比](shots/compare.png)

## 本地运行

需要 Node.js：`./serve.sh`，然后打开 http://127.0.0.1:8080/

## 请注意

- 年代切片是用 GHSL 100 m 建成区数据对现有建筑的**推断，不是历史复原**；道路、水系、楼高沿用基准数据，拆除的建筑不会出现。
- 建筑轮廓来自遥感提取，存在合并、漏识和数米级偏差，数量不等于真实房屋数。不可用于测绘或工程。
- 前洋村位置由熟悉当地者在卫星图上指认，不是行政界线。村中密集老房区（约 11 公顷）在 GBA 源数据中几乎没有轮廓，模型里显示为空白，实际有房；其他老村也可能有同类缺漏。

方法与验收见 [REPORT.md](REPORT.md)，数据来源与重建步骤见 [DATA.md](DATA.md)，取舍见 [DECISIONS.md](DECISIONS.md)。

## 数据署名与许可

- © OpenStreetMap contributors，[ODbL 1.0](https://www.openstreetmap.org/copyright)
- GlobalBuildingAtlas，Zhu 等 (2025)，部分 ODbL、部分 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)，**仅限非商业使用**；本项目做了裁剪、去重和三维化
- Contains modified Copernicus DEM data (2026). © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.
- GHS-BUILT-S R2023A，European Commission JRC，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Three.js，MIT
