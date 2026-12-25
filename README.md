# 逛展地图 · AisleMap

[**打开地图**](https://111.229.150.20/cpmap/) · [English](README.en.md) · [本地运行](#本地运行) · [MIT](LICENSE)

AisleMap 是为 COMICUP 33 制作的非官方手机地图。它在浏览器里还原了国家会展中心（上海）一层的 **8 个展馆**，收录 **11,586 个点位**，支持查摊、跨馆步行导航、查找集章点和分享心愿单。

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
git clone https://github.com/fengx1a0/cppmap.git
cd cppmap
npm start
```

[本地地图](http://127.0.0.1:8787/cpmap/) · [定位自测页](http://127.0.0.1:8787/cpmap/check/) · [开发与测试](CONTRIBUTING.md) · [部署与回退](deploy/README.md)

[导航与权限](docs/navigation.md) · [定位模拟](docs/position-replay.md) · [现场验证](docs/field-test.md) · [版本记录](CHANGELOG.md)

## 署名与许可

原版应用 **「小多web」** 由 **多不会（duobuhui）** 制作，逛展地图由 fengx1a0 改编维护。项目代码采用 [MIT 许可证](LICENSE)。另见[资料来源](NOTICE.md)与[安全说明](SECURITY.md)。
