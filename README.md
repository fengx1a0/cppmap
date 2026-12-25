# 逛展地图 · AisleMap

[**打开地图**](https://111.229.150.20/cpmap/) · [English](README.en.md) · [本地运行](#本地运行) · [MIT](LICENSE)

COMICUP 33 非官方手机地图，覆盖国家会展中心（上海）一层的 **8 个展馆、11,586 个点位**。从地铁口到展馆入口，再到摊位前的过道，打开浏览器就能分段查路。

<p align="center">
  <a href="docs/screenshots/overview.png"><img width="32%" src="docs/screenshots/overview.png" alt="CP33 八馆总览，中央广场连接四组展馆"></a>
  <a href="docs/screenshots/booth.png"><img width="32%" src="docs/screenshots/booth.png" alt="2.1 馆贰T69 的位置、所属专区和同排邻号"></a>
  <a href="docs/screenshots/navigation.png"><img width="32%" src="docs/screenshots/navigation.png" alt="前往贰T69 的导航卡，显示剩余 23 米、9 米后左转，使用模拟定位"></a>
</p>
<p align="center"><sub>八馆总览　·　摊位详情　·　步行导航（模拟定位）</sub></p>

## 从 7.1 馆走到贰T69

搜 `2T69`，点开「贰T69」就能看到所属专区和同排邻号。点「去这里」默认从当前位置出发。想提前看路线，可以把起点改成「常服普票入口」。

地图用边长 **0.5 米** 的网格模拟馆内通行。路线会绕开立柱、隔墙和蛇形排队栏，终点落在摊桌前的过道上。规划时还会考虑 7.1 馆的单向通行和西步道下午 3 点起的分流。

这条路线从 7.1 馆 01 门出馆，经过商业回廊和东北馆间通道。切换路线偏好，可以看到进馆门和步行距离的变化。

| 路线偏好 | 2.1 馆入口 | 步行距离 |
| --- | --- | ---: |
| 默认 | 03 门 | 约 375 米 |
| 大路优先 | 01 门 | 约 383 米 |
| 大门优先 | 01 门 | 约 373 米 |

点「开始导航」后，箭头跟随你移动，卡片提示还有几米转弯。定位短暂中断时，手机可结合步数和朝向估算位置，信号恢复后自动接续。圆圈表示预估范围，室内定位精度有限，最后几米请核对摊号。

## 入场、集章和心愿单

- **按票种找入口**，从地铁口或下车点查到排队位置，再把对应入口设为起点。入场图覆盖常服普票、COS、VIP 等六类身份。
- **按馆找集章点**，搜 `二馆集章` 就能从全场 171 个相关摊号中筛出 35 个。输入街道名、展商名或「卫生间」也能查位置。
- **把心愿单发给朋友**，只需复制一段文字分享码。朋友粘贴即可导入摊位和可选备注，双方能各自按馆筛选、标记已逛。
- 入场前联网打开地图，加载后就能**离线查摊、算路线和改心愿**。在 HTTPS 地图的「地图说明」里看到「本版已缓存」后，只要浏览器保留缓存，断网也能重新打开。

<details>
<summary>查看入场指引、跨馆路线和心愿单截图</summary>

<p align="center">
  <a href="docs/screenshots/access.png"><img width="32%" src="docs/screenshots/access.png" alt="从地铁 2 号线 5 号口到 7.1 馆常服普票入口的场外指引"></a>
  <a href="docs/screenshots/route.png"><img width="32%" src="docs/screenshots/route.png" alt="从常服普票入口到贰T69 的 375 米跨馆步行路线和门号"></a>
  <a href="docs/screenshots/wishlist.png"><img width="32%" src="docs/screenshots/wishlist.png" alt="示例心愿单，四个摊位已逛一个，带分馆筛选、备注和分享码入口"></a>
</p>

</details>

定位和运动数据只在手机上处理。心愿单默认保存在当前浏览器，可选[云备份](server/README.md)。更换浏览器、设备或站点前，建议先复制分享码。

## 本地运行

需要支持 SQLite 的 Python 3.10+。以下命令使用 Node.js 22.2+ 和 npm。

```sh
git clone https://github.com/fengx1a0/cppmap.git
cd cppmap
npm start
```

打开[本地地图](http://127.0.0.1:8787/cpmap/)或[定位自测页](http://127.0.0.1:8787/cpmap/check/)。运行 `npm run test:position` 可复演 [19 种定位场景](docs/position-replay.md)，包括跨馆、偏航和信号中断。

[开发与测试](CONTRIBUTING.md) · [部署与回退](deploy/README.md) · [手机导航](docs/navigation.md) · [版本记录](CHANGELOG.md)

## 署名与许可

原版应用 **「小多web」** 由 **多不会（duobuhui）** 制作，逛展地图由 fengx1a0 改编维护。项目代码采用 [MIT 许可证](LICENSE)。同人摊号按场地图推算，实际布置与通行请以现场为准。详见[资料来源](NOTICE.md)与[安全说明](SECURITY.md)。
