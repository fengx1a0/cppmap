# 逛展地图 · AisleMap

[**换展指南**](docs/events.md) · [录入地点](docs/places.md) · [图上量点](docs/measure.md) · [English](README.en.md) · [MIT](LICENSE)

面向国家会展中心（上海）一层的手机地图。**场馆模型共用，每场展会独立配置。** 在 `模块分支` 上，换开放馆、VIP 通道、摊排、展台尺寸、集章点和分流规则，只需准备一份展会数据。默认场次仍为 [CP33](events/cp33/)。

## 用下一场展会的数据

```sh
git clone --branch 模块分支 https://github.com/fengx1a0/cppmap.git
cd cppmap
npm start -- --event demo26
```

在[本地地图](http://127.0.0.1:8787/cpmap/)预览虚构的[纸上漫游示例展](events/demo26/)。它只开放三个馆，原入场区改为市集，VIP 入口移到西北侧。手机卡片和地图标注跟着数据变化。

<p align="center">
  <a href="docs/screenshots/module-overview.png"><img width="32%" src="docs/screenshots/module-overview.png" alt="仅有 2.1、3.1、7.1 三馆开放的示例展"></a>
  <a href="docs/screenshots/module-access.png"><img width="32%" src="docs/screenshots/module-access.png" alt="西北侧 VIP 入口与新票种"></a>
  <a href="docs/screenshots/module-strip.png"><img width="32%" src="docs/screenshots/module-strip.png" alt="可双向进入的 7.1 馆市集，横排展位与集章"></a>
</p>
<p align="center"><sub>按场次开放展馆　·　更换贵宾入口　·　改变摊排与集章点</sub></p>

新建空白场次后，可用[本地量点工具](docs/measure.md)对齐平面图，点两个角得到展台中心和尺寸，复制 CSV 行到地点表。连续编号区域可用一段摊排配置生成。构建时会检查重号 ID、越界、失效引用、占地重叠和不可通行的停靠点。

```sh
npm run event:new -- spring27 --name '春季创作展' --date 2027-04-30 --halls 2,3,7
npm run measure -- spring27
npm run check:event -- spring27
npm start -- --event spring27 --port 8788
```

地图一次只打包当前场次。心愿、备份和分享码按展会 ID 区分。[场次结构与发布前验收](docs/events.md)介绍了各项字段、导入流程与当前适用范围。

## CP33 地图

[CP33 正式版代码](https://github.com/fengx1a0/cppmap/tree/v1.7.0)还原了八个展馆，共 11,586 个点位，以下截图和统计来自该场次。

<p align="center">
  <a href="docs/screenshots/overview.png"><img width="32%" src="docs/screenshots/overview.png" alt="八馆总览与中央广场"></a>
  <a href="docs/screenshots/booth.png"><img width="32%" src="docs/screenshots/booth.png" alt="摊位详情卡显示所属专区、摊排和相邻摊号"></a>
  <a href="docs/screenshots/navigation.png"><img width="32%" src="docs/screenshots/navigation.png" alt="模拟定位下的方向箭头、预估范围和转弯提示"></a>
</p>
<p align="center"><sub>八馆总览　·　摊位详情　·　步行导航（模拟定位）</sub></p>

## 场馆建模与导航

同一张地图能从**八馆总览**放大到**单个摊位**。总览展示展馆、广场和连廊，放大后逐级显示主题街道、摊排和摊号。同人摊号按场地图推算，详情卡可查看同排邻号。

地图用**边长 0.5 米的网格**模拟馆内通行，分别标记摊桌占地和摊前通道。规划路线时会绕开立柱、隔墙和排队栏，考虑单向出入口和分时分流。可单独或同时选择「大路优先」和「大门优先」。

步行导航默认从**当前位置**出发，也可手选起点。手机结合系统定位、步数和朝向更新方向箭头、剩余距离和转弯提示。定位短暂中断时，可根据步数沿路线估算位置。圆圈表示预估范围，室内定位仍需对照现场门牌和摊号。

## 逛展工具

- **入场指引**覆盖常服普票、COS、VIP 等六类身份，提供地铁出站、下车点、停车与接驳信息。
- **地点搜索**支持摊号简写、街道、展商和服务设施检索。171 个集章相关摊号可按馆筛选。
- **心愿单**按馆整理想逛的地点，可添加备注、标记已逛。朋友之间可用文字分享码导入地点，按需附上备注，各自保留已逛进度。
- **心愿路线**可以一次规划全部收藏，也能自选地点。默认按当前位置安排首站，也可以指定先去哪一站。预览只显示站间路线，开始导航才接入当前位置。用一段[路线码](docs/navigation.md#路线码)就能和朋友分享行程，各自保留已逛进度。
- 地图加载完成后可**离线查摊、看入场图、算路线和编辑心愿单**。HTTPS 版显示「本版已缓存」后，只要浏览器保留缓存，断网也能重新打开。

<details>
<summary>查看入场指引、心愿单和多站路线截图</summary>

<p align="center">
  <a href="docs/screenshots/access.png"><img width="32%" src="docs/screenshots/access.png" alt="按票种和出发点切换的入场示意图"></a>
  <a href="docs/screenshots/wishlist.png"><img width="32%" src="docs/screenshots/wishlist.png" alt="心愿单里的规划全部、分享和粘贴分享码入口"></a>
  <a href="docs/screenshots/route.png"><img width="32%" src="docs/screenshots/route.png" alt="心愿路线预览，地图标出跨馆顺序，卡片列出各站距离和预计总用时"></a>
</p>

</details>

定位和运动数据只在手机上处理。心愿单默认保存在当前浏览器，可选[云备份](server/README.md)。

## 本地运行

需要支持 SQLite 的 Python 3.10+、Node.js 22.2+ 和 npm。

```sh
npm start
```

[本地地图](http://127.0.0.1:8787/cpmap/) · [定位自测页](http://127.0.0.1:8787/cpmap/check/) · [开发与测试](CONTRIBUTING.md) · [部署与回退](deploy/README.md)

[导航与权限](docs/navigation.md) · [定位模拟](docs/position-replay.md) · [现场验证](docs/field-test.md) · [版本记录](CHANGELOG.md)

## 署名与许可

原版应用 **「小多web」** 由 **多不会（duobuhui）** 制作，逛展地图由 fengx1a0 改编维护。项目代码采用 [MIT 许可证](LICENSE)。另见[资料来源](NOTICE.md)与[安全说明](SECURITY.md)。
