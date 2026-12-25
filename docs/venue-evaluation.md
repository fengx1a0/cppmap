# 上海虹桥国家会展中心一层定位核验

**可以用现有坐标判断大致方向，馆门和摊号需要目视确认。** 2026-12-25 UTC 复核时，公开地图上两座天桥连线与项目图右相差约 0.07°。但同名银行点与项目相距约 36 米。沿垂直于外墙的方向，进博会示意图上的外侧门图标与项目门中心相差约 19–23 米。不能把[原配准的 10 米余量](positioning.md)当作上限，也没有足够证据移动整张图。这里没有使用 iPhone 真机读数、现场测量或轨迹。

## 一台 iPhone 到场后先验证什么

[国家会展中心（上海）](https://www.neccsh.com/cecsh/exhibition/synthesis.jspx)在虹桥商务区。[商业广场](https://www.neccsh.com/cecsh/exhibition/square.jspx)有 0、8、16 米三个连通层。先确认自己在 0 米层，再记**馆号和门号**。只在允许通行的区域测，按现场导流走，不为测试穿越封闭门或折返单行道。

| 项目一层平面中的距离 | 对识别的影响 |
| --- | --- |
| 7.1 和 8.1 馆相对的 04 门中心相距 30 米 | 从一侧门中心向对面偏 15 米就到两点等距线。站在通道中央，仅靠离哪扇门近无法判馆 |
| 1.1 馆 01、02 门中心相距 14.76 米 | 从门中心沿墙偏 7.38 米即可能选错相邻门 |
| 壹A01、壹A02 的导航点相距 1 米 | 普通摊位按图推算，末段应看摊牌。位置圈不能确认单个摊位 |

到场前可在任意已量好的 20 米直线测试计步，在同一位置静止 30 秒观察读数散布。这两项只能检查手机和浏览器的表现。即使在家里每次都落在同一位置，也不能证明会展中心定位准确。

若现场许可，优先选 **8.1 馆通道侧 01 → 04 → 07 门**，中心在图上约为 (95.0, 73.8)、(158.6, 137.4)、(222.0, 200.8)，两段直线间距分别为 89.92 和 89.73 米。这里的距离是模型值，绕行、排队或沿门侧行走会改变步行距离。项目中 7.1 馆只允许由 01 门单向出馆，不能把其余门当作测试通道。

1. 每处在不挡路的固定位置停约 30 秒，记录相对门中心的站位、未经吸附或手动校准的系统落点、报告精度和时间。没有新读数就记缺测。一次停留内的重复值属于同一组。
2. 分别计算每组图上 x、y 中位数减去预期站位的差，另记停留时的散布。可在 01 门确认起点，04 和 07 门先保留为验证点，再按需要校准。若用同一点校准并打分，结果会过于乐观。
3. 在另一翼补一个不共线的点，例如 1.1 馆 05 门。条件允许时换时段再测。同向偏移可查坐标来源，随翼旋转的偏移可查门厅位置，忽左忽右可查手机信号。单机仍无法分离设备固定偏差和底图平移。若方向或楼层存疑，优先让用户按可见地标确认位置。

## 地图 API 能验证哪些部分

通过 [Overpass 只读 API](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html) 查询场馆周边，数据时间为 2026-12-25T00:03:04Z。取未用于原四条馆间服务路拟合的节点，以原参数固定投影，未重新拟合。地理数据 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，所附 OSM 节点摘录按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。坐标单位为米，圆庭中心为原点，图右 x 为正，图下 y 为正。

| 参照物及版本 | 取点方法，节点均为 v1 除非注明 | 投影 (x, y) | 离对应图轴 |
| --- | --- | --- | --- |
| [东天桥](https://www.openstreetmap.org/way/524815060) v2 | 近馆端 5106630588 v2 | (337.25, 0.49) | 0.49 米 |
| [西天桥](https://www.openstreetmap.org/way/524995642) v1 | 横段两端 5108035953、5108035952 的中点 | (−338.62, −0.36) | 0.36 米 |
| [北侧过街点一](https://www.openstreetmap.org/way/1442179899)、[二](https://www.openstreetmap.org/way/1442179900) 均 v1 | 两条过街线与同一车道交点 13233143955、13233143960 的中点 | (4.02, −373.72) | 4.02 米 |
| [南侧停车入口](https://www.openstreetmap.org/node/13234254777) v2 | 13234254777 | (0.68, 291.58) | 0.68 米 |

- 西至东相距 675.87 米，真方位 58.93°，对照图右 58.86°。南至北相距 665.30 米，真方位 329.15°，对照图上 328.86°。用 [GeographicLib](https://geographiclib.sourceforge.io/html/python/code.html) 的 `Geodesic.WGS84.Inverse` 对原经纬度直接逆解也得到 58.93° 和 329.15°。中点按经纬度分别取均值。
- 东侧近端和北侧过街点与原拟合道路有同批编辑。另把东侧换成同一直段的 [5106630587](https://www.openstreetmap.org/node/5106630587)，它和西天桥两节点都保存着 2017 年的 v1，连线 826.79 米、真方位 58.98°。这组旧点只补查方向，最远点距原点约 488 米。
- 以上假定天桥、停车入口和过街点接近场馆对称轴。[东天桥接 8 米层](https://www.shhqcbd.gov.cn/ywdt/mtjj/8092.html)，道路也未必供观众步行。这些距离只反映**垂直于轴的一个分量**，沿轴相差数十米也可能完全通过检查。不同节点或不同编辑日期仍可能共用影像。不能据此估算一层门中心的水平误差或手机定位精度。

**反例也保留在工具里。** [银行节点 6102473585 v3](https://www.openstreetmap.org/node/6102473585) 没有楼层，投影为 (−33.10, 7.56)，距同名项目点 R-L115 为 35.79 米，两者是否同一门面未知。2014 年的地铁 [3 号口](https://www.openstreetmap.org/node/3080483133)、[4 号口](https://www.openstreetmap.org/node/3080483433) 均为 v1，投影为 (−135.83, −50.91)、(−182.43, −52.90)，套用一层平面会被判到 4.1 馆。历史点位、楼层和地标定义都可能不同。本次公开数据没有提供可核实的一层分馆门号经纬度，不能自动将这些点作为校准基准。

## 馆方图纸与门号

[场馆图纸目录](https://www.neccsh.com/cecsh/tzhsyt/index.jhtml)列出的 2024-11-27 一层成果图，对照 [2025 进博会服务点示意图第 2 页](https://www.ciie.org/resource/static/zbh/default/assets-2025/download/PDF/2025CIIEOn-SiteTranslationServicePointsDiagramEn.pdf#page=2)，外墙两组成排门扇分别与内侧两组大门近似对齐。下表的内侧指两馆共用通道侧，省略靠圆庭的 01 门。

| 馆方单馆图 | 内侧门 | 对应外侧门，按从近圆庭到远圆庭排序 | 旧版 `cea7289` 错标的外侧优先门 |
| --- | --- | --- | --- |
| [1.1](https://www.neccsh.com/cecsh/u/cms/www/202411/271626414bha.pdf)、[2.1](https://www.neccsh.com/cecsh/u/cms/www/202411/27162549v09q.pdf) | 05、08 | 19、16 | 18、15 |
| [3](https://www.neccsh.com/cecsh/u/cms/www/202411/27162508j36i.pdf)、[4.1](https://www.neccsh.com/cecsh/u/cms/www/202411/27162450cwdp.pdf)、[5.1](https://www.neccsh.com/cecsh/u/cms/www/202411/27162424vqxj.pdf)、[6.1](https://www.neccsh.com/cecsh/u/cms/www/202411/271623444d9a.pdf)、[7.1](https://www.neccsh.com/cecsh/u/cms/www/202411/27162305lsd8.pdf)、[8.1](https://www.neccsh.com/cecsh/u/cms/www/202411/271620125odi.pdf) | 04、07 | 20、17 | 19、16 |

旧版把大门偏好给了相邻门，项目中的门中心沿墙相差 31 米。当前 [floor.js](../floor.js) 已改外侧优先标记，保留原门中心和开口宽度。门扇符号不能推断 CP33 当日开放范围、通行净宽或是否允许穿行。该修正影响选路，不能提高手机传感器精度。

### 尺度与示意图的局限

- [进博会参展商手册第 4.1 节](https://www.ciie.org/resource/static/zbh/default/assets-2025/download/PDF/2025CIIEExhibitorManualPartFullEditionCn.pdf#page=16)给出单馆 269 × 106 米。脚本量取八馆平面长边及端边，均与该标称尺寸相符。展馆外角到圆庭最远 397.85 米。单独把图旋转 1° 会产生约 6.94 米偏差，单独放大 1% 会产生约 3.98 米偏差。这里只做灵敏度分析。
- 用 7.1 成果图检查标称门距。`pdftoppm -scale-to 1800 -singlefile -png` 渲染后，长边约 1584 像素，内侧 04 与 07 门扇中心沿长边约 530 像素。按 269 米换算约 90 米。单馆测量只查局部尺度，不能确定该馆离圆庭多远。
- 在上述进博会总图取表中 32 个门图标，按 16 组同墙间距各约 90 米估计统一比例。脚本取黑色像素重心，实得间距 132.1–137.6 像素，平均比例约 1.506 像素/米。以 32 点均值近似图心，按图轴对齐。对每个门计算换算图标位置减项目门中心，沿馆长由圆庭向外为正，横向由馆间通道向外墙为正。
- 沿馆长的差约 **+5.8 至 +9.7 米**，内侧门横向约 **−7.1 至 −3.6 米**，外侧门横向约 **+19.2 至 +23.4 米**。图标可能放在门厅或外廊，示意图也可能为标注留白。比例、图心由同组图标估出，不能把这些差值当作地面真值。适合给模拟增加沿翼向外 8 米、外侧门横向 20 米的偏移情景，先观察是否误判相邻门，再决定现场优先测哪些点。

## 复算

项目根目录执行以下命令。默认只用 [脚本](../tools/venue-evaluation.cjs)附带的 10 个 OSM 节点和当前平面，无手机、无需网络。测试包括用于验证读图流程的合成灰度点阵。

```sh
node tools/venue-evaluation.cjs
node --test tests/geo.test.cjs tests/venue.test.cjs
```

可选的外部复核只查询上述 10 个公开节点，不发送用户坐标。`--osm` 对节点版本和经纬度逐项核对，缺失或变更会报错。复查服务图需本机安装 Poppler，验证时使用 26.11.0。原图版权归发布方，项目不附原图。若文件摘要或版式变化，请先人工复核再读图。

```sh
work=$(mktemp -d)
curl -fsSG --max-time 45 -A 'cpmap-venue-check/1.0' \
  --data-urlencode "data=$(node tools/venue-evaluation.cjs --query)" \
  https://overpass-api.de/api/interpreter -o "$work/osm.json"
node tools/venue-evaluation.cjs --osm "$work/osm.json"

curl -fsS --max-time 45 -o "$work/plan.pdf" \
  https://www.ciie.org/resource/static/zbh/default/assets-2025/download/PDF/2025CIIEOn-SiteTranslationServicePointsDiagramEn.pdf
shasum -a 256 "$work/plan.pdf"
# 0d43200395f25228bfb2c984b5e7540dccf109da5eeb15383963c5d175a70efe
pdftoppm -f 2 -l 2 -scale-to 2100 -singlefile -gray "$work/plan.pdf" "$work/plan"
node tools/venue-evaluation.cjs --pgm "$work/plan.pgm"
```
