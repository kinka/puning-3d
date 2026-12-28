# 普宁 · 三维城市图集

**在线浏览：https://kinka.github.io/puning-3d/**（电脑或手机浏览器，需支持 WebGL2）

广东省普宁市全市域的交互式三维模型，含地形、道路、水系和 69,178 个基准建筑体块。第二期增加 **2026 同季卫星观测**，可与 1980–2020 推断切片或基准滑动对比。

## 四十年回前洋

点「播放 · 四十年回前洋」，用 30 秒从全市经过城区、麒麟镇到前洋村。可跳过、重播；片尾点「自己看看」进入 2026 地图。首次进入不播放，系统开启减少动态时按年代切换静止机位。也可以直接看 [竖屏 MP4](share/qianyang.mp4)（静音，约 31 MB）或 [成片六帧](shots/film.png)。

- 手机单指拖动，双指缩放、旋转；「图层与说明」收纳氛围、声音、图层、统计、署名与史料。若浏览器缺 WebGL2 则显示本地静态预览。
- 「黄昏」「夜晚」的光影、窗灯、路灯都是程序示意，不是当地灯光观测。切到这些模式会关闭影像及专题着色；打开专题回到白天。「环境声」默认关，点击后在本地合成风、水和虫鸣，非现场录音。
- 选历史年代查看当个十年的小注，年份以注内为准；点出处才离开本站联网阅读。怀旧色调可关，分屏自动取消着色。模型不是老照片或逐栋复原。
- 本地验证 `node scripts/verify.mjs`，重做视频 `node scripts/film.mjs`（另需 FFmpeg 与 ffprobe）；资源生成顺序见 [DATA.md](DATA.md)。

![普宁城区 1980 推断 / 2026 观测叠加](shots/1980-2026.png)

- 选「2026」查看基准体块、2026 年 10 月 7 日至 11 月 21 日合成影像及红色疑似新增斑块。「查看最大斑块」可飞到实例。31 片共 7.59 公顷是保守筛选出的候选，**不是全市增量**，不计入体块数，不能与 2020 直接作差。
- 打开「滑动对比」，下拉选择左期，时间轴选择右期。点「2019 / 2026 纯影像」可暂时隐藏模型及专题色，只看同机位的秋季真彩影像，拖动圆钮对照；「返回模型」恢复。
- 选「前洋村」，在基准或 2026 打开紫色斜纹「源数据缺轮廓」。全市共 857.50 公顷疑似缺口，是区域提示而非实测房屋占地。见 [前洋影像对照](shots/qianyang-photos.png) 和 [变化判读记录](review/points.csv)。

## 本地运行

需要 Node.js：`./serve.sh`，然后打开 http://127.0.0.1:8080/

## 请注意

- 1980–2020 切片是用 GHSL 100 m 建成区数据对现有体块的**推断，不是历史复原**；道路、水系、楼高沿用基准，拆除建筑不能还原，老村漏识也会影响各期存量。
- 2026 真彩观测不是逐栋普查。新增层偏向有明亮屋面的成片变化，不展示拆除。第二轮 125 点目视复核中，变化用户精度 96%，样本生产者精度 88.89%。这是同源影像复核而非实地检验。
- 建筑轮廓来自遥感提取，存在合并、漏识和数米级偏差，数量不等于真实房屋数。不可用于测绘或工程。
- 「前洋怡孝楼」标牌的位置取自高德地图公开地点（B0HB5AVC1L），由 GCJ-02 换算为 WGS84，可能有几米偏差；在前洋村提示条点「看前洋怡孝楼」可直接飞到。该楼为近年新建，标牌只在 2026 显示；标牌下的体块不代表它的真实外形。
- 前洋村含南北两片聚落，由熟悉当地者确认，不是行政界线。北片中部的密集老房区（约 11 公顷）在 GBA 源数据中几乎没有轮廓，模型里显示为空白，实际有房；其他老村也可能有同类缺漏。

方法与验收见 [REPORT.md](REPORT.md)，数据来源与重建步骤见 [DATA.md](DATA.md)，取舍见 [DECISIONS.md](DECISIONS.md)。

## 数据署名与许可

- © OpenStreetMap contributors，[ODbL 1.0](https://www.openstreetmap.org/copyright)
- GlobalBuildingAtlas，Zhu 等 (2025)，部分 ODbL、部分 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)，**仅限非商业使用**；本项目做了裁剪、去重和三维化
- Contains modified Copernicus DEM data (2026). © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.
- GHS-BUILT-S R2023A，European Commission JRC，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Contains modified Copernicus Sentinel data (2019, 2026)，Sentinel-2 L2A，经 SCL 掩云、合成、裁剪及变化筛选。判读图板亦使用上述数据。
- Three.js，MIT
