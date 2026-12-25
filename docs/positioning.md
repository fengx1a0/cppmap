# CP33 一层平面与手机定位

2026-12-24 UTC，按国家会展中心（上海）公开几何资料配准，尚无现场控制点或真机轨迹。适用范围是中央广场周围约 500 米。**不能据此辨认楼层、单个摊位或确认到达。** 校准和测试均只用了公开场馆位置与合成点。

| 参数 | 采用值 | 含义 |
| --- | --- | --- |
| `CPGeo.origin` | 31.1916904° N，121.2974656° E | 四条馆间轴线的拟合交点，对应图上圆庭中心 (0, 0) |
| `mapUp` | 328.86° | 图上方指向真北偏西 31.14°，图右指向真方位 58.86° |
| 比例 | 1 图上单位 = 1 米 | x 向右，y 向下。与 `map.js`、`floor.js` 一致 |
| `declination` | −6.52° | 展期当地地磁偏角，仅用于磁北读数 |
| `uncertainty` | 10 米 | 约取两组图源中心差的两倍作工程余量，无统计置信度或误差上界保证。设备误差与推算漂移需另计 |

## 位置和方向

按 [W3C Geolocation](https://www.w3.org/TR/geolocation/#coordinates_interface) 将 `coords.latitude`、`coords.longitude` 依次传给 `project(lat, lon)`，得到 `[x, y]`。反向用 `unproject(x, y)`。无效数值或经纬越界返回 `[NaN, NaN]`。场外点不夹到边界。两项运算在本机完成，无联网、存储或坐标服务调用。

OSM 和此接口都使用 [WGS84](https://wiki.openstreetmap.org/wiki/Converting_to_WGS84)。[高德说明](https://lbs.amap.com/faq/advisory/others/39838)区分 GCJ-02 与 WGS84。不能将高德坐标、百度坐标或底图拾取值直接代入。此处没有接入这些底图，不按所在地自动叠加偏移。现场若出现稳定的大幅偏移，应先核对信号质量和已知地标，避免强行把场外点吸到室内。

- `bearing(degTrueNorth)` 将真方位转为图上角度，零朝上、顺时针递增。`toTrue(degMap)` 反向换算。`coords.heading` 是相对真北的移动方向，静止或无效时可能为空。
- [Apple 的 webkitCompassHeading](https://developer.apple.com/documentation/webkitjs/deviceorientationevent/1804777-webkitcompassheading) 是相对磁北的设备朝向。先剔除负值等无效读数，对屏幕方向做一次校正后，用 `magneticBearing(deg)` 换算。它按 [NOAA 的符号约定](https://www.ncei.noaa.gov/products/magnetic-declination) 加一次磁偏角再转为图上角度。磁北对应图上 24.62°，真北对应 31.14°。场馆钢结构和手机姿态仍会带来误差。
- 以 [WMM-2025](https://www.ncei.noaa.gov/products/world-magnetic-model) 在场馆原点、高度 0 千米、2026-12-26 计算。[pygeomag 1.1.0](https://pygeomag.readthedocs.io/en/latest/api.html) 的 `GeoMag().calculate(glat=31.1916904, glon=121.2974656, alt=0, time=2026+359/365).d` 为 −6.52452°。其他地点或日期须重新评估。

## 如何复算

地理数据 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。以下为 2026-12-24 UTC 读取的公开元素，节点可通过 [OSM API](https://api.openstreetmap.org/api/0.6/way/1442300065/full.json) 查询。应用只需要拟合参数。

1. [场馆官网](https://www.neccsh.com/cecsh/connectus.jspx)给出东侧涞港路、西侧诸光路、北侧崧泽大道和南侧盈港东路。[展馆介绍](https://www.neccsh.com/cecsh/exhibition/venue.jspx)注明虹馆在东厅。结合 [OSM 主楼](https://www.openstreetmap.org/way/345301248)及地标消除四重对称的方向歧义。[进博会 2025 参展商手册第 4 节](https://www.ciie.org/resource/static/zbh/default/assets-2025/download/PDF/2025CIIEExhibitorManualPartFullEditionCn.pdf#page=16)的单馆尺寸为 269 × 106 米，与项目馆内边界一致。固定米制比例，未将道路端点当成展厅墙角。
2. 取下表四条馆间服务路的直线段。道路记录来自 [2025-10-14](https://www.openstreetmap.org/changeset/173285629) 和 [2025-10-15](https://www.openstreetmap.org/changeset/173310106) 的 OSM 编辑，来源标为 Bing。假设这些线近似对应两馆之间的中线，未假设服务路可供访客通行。

| 方向与相邻展馆 | OSM way 与版本 | 两个节点，均 v1 | 两端到拟合轴的横向距离（米） |
| --- | --- | --- | --- |
| 图东北 1 / 2 | [1442300065](https://www.openstreetmap.org/way/1442300065) v1 | 13234255332、13234255331 | 0.25、0.34 |
| 图西北 3 / 4 | [1442179898](https://www.openstreetmap.org/way/1442179898) v2 | 13233143918、13233143917 | 0.60、0.22 |
| 图西南 5 / 6 | [1442300067](https://www.openstreetmap.org/way/1442300067) v1 | 13234252787、13234252786 | 0.39、0.19 |
| 图东南 7 / 8 | [1442300066](https://www.openstreetmap.org/way/1442300066) v1 | 13234255129、13234255128 | 0.11、0.25 |

3. 用 [GeographicLib 2.1](https://geographiclib.sourceforge.io/html/python/code.html) 的 WGS84 逆解，将节点相对临时参考点 (31.19168, 121.29752) 的距离、方位换成东向 E 和北向 N 米数。减去待定中心，令图上方真方位为 θ，计算 `x = E cos θ − N sin θ`、`y = −E sin θ − N cos θ`。东北和西南两轴用 `(x+y)/√2`，另两轴用 `(x−y)/√2` 作横向残差。固定 θ 时对中心做最小二乘，按 0.0001° 步长在 −31.4° 至 −31.0° 内搜索使八点残差平方和最小的角。得到 θ 约 −31.1373°，中心约 (31.19169036, 121.29746563)。采用表头处舍入值后，横向均方根约 0.326 米，最大 0.601 米。这只检验同源线段的一致性。
4. 客户端在中心处按 WGS84 曲率将经差乘 95,312.686、纬差乘 110,872.765 得到米数，再用相同旋转。沿 0° 至 359° 每度从原点正解 500 米，对照局部线性近似，最大平面差约 0.014 米。此项只衡量投影公式误差。

## 独立检查与现场限制

- 用未参与拟合的双侧车道取同端节点的中点。[西侧](https://www.openstreetmap.org/way/1442179914) v2 的节点下标对为 (0,10)、(1,9)，[东侧](https://www.openstreetmap.org/way/1442300115) v1 和 [南侧](https://www.openstreetmap.org/way/1442300064) v1 均为 (4,17)、(5,16)，从 0 计数。六个中点离对应图轴的距离依次约 0.87、0.56、0.35、0.25、0.41、0.02 米，同源横向均方根 0.49 米。[虹馆](https://www.openstreetmap.org/node/13396421455)落在 (261, 15)，[地铁站点](https://www.openstreetmap.org/node/13208864391)在 (−105, 5)，仅用于辨别方位。
- 另取 [四瓣建筑](https://www.openstreetmap.org/way/1190537796) 1190537796–1190537799 靠圆庭的弧线节点，分别为 11054345706–711、11054345745–750、11054345784–789、11054345823–828（各段末尾三位替换）。这些节点来自 [2023-07-19 的另一组编辑](https://www.openstreetmap.org/changeset/138702899)，来源标为 Mapbox Satellite 和 OSM GPS traces。以 24 点最小二乘拟合圆方程，圆心 (31.19169421, 121.29751690)，半径 52.17 米，径向均方根 0.53 米。圆心与道路轴线交点相距 **4.91 米**。影像和楼层差异都可能造成偏移，采用与一层通道更相关的轴线交点。
- 现场复核应在一层已知门号、中央广场和不同翼的通道上分别检查静止偏差与行走方向，区分设备漂移、临时布展变化与稳定的地图偏移。单个读数不足以重新拟合全场。离线回归用 `node --test tests/geo.test.cjs`。
