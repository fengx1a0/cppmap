# 逛展地图 · AisleMap

手机展会地图的定位、步行估算与心愿单组件。**原版应用「小多web」，原版作者多不会（duobuhui）。** 本项目由 fengx1a0 改编维护，非活动或场馆官方产品。

[打开 CP33 地图](https://111.229.150.20/cpmap/) · [iPhone 定位自测](https://111.229.150.20/cpmap/check/) · [English](README.en.md) · [更新记录](CHANGELOG.md)

这里发布独立开发的组件、与线上一致的自测页、示例和测试。线上 CP33 还使用原版界面、路网和展商目录，这些内容未随公开版分发。示例走廊和心愿点位只用于开发，无法复原线上场次或生成兼容的分享码。

## 先试一次

有 iPhone 时，在 Safari 中打开[自测页](https://111.229.150.20/cpmap/check/)，量一段 20 米直线走三轮。再在任意地点静置 30 秒，观察位置波动。到馆后可选 8.1 馆的 01、04、07 门和另一翼的 1.1 馆 05 门，比较读数和地图的偏差。每处用一层门中心附近允许停留的位置，不要阻挡通行。

只有 Mac 时可以直接跑合成测试。需要 Node.js 22.2 以上和带 SQLite 的 Python 3.10 以上。运行时不依赖第三方库。

```sh
git clone https://github.com/fengx1a0/cppmap.git
cd cppmap
npm test
npm run test:position
npm run test:venue
npm start
```

打开 [127.0.0.1 的本地自测页](http://127.0.0.1:8787/)。`npm start` 只监听本机，按 Ctrl+C 停止。单独运行 `npm run build` 可生成 `dist/check/index.html`，发布到自己的 HTTPS 站点即可在手机上测试。手机不能用 Mac 的回环地址访问，局域网明文网址通常也无法获取传感器。

iPhone 点「复制摘要」后，将文字放到 Mac 的剪贴板。运行 `pbpaste | node tools/compare-field.cjs` 汇总多轮测量。工具不会上传摘要或改写校准参数。至少有三个不同的参考点时，可以用其余点预测留出的点，检查固定偏移能否复现。

## 能做什么

| 路径 | 用途 |
| --- | --- |
| [location.js](location.js) · [navigation-ui.js](navigation-ui.js) | 按用户操作申请定位和运动权限，识别 iOS 与安卓，允许手动选择。前台约 3 秒没有可用新位置时尝试补取 |
| [geo.js](geo.js) · [motion.js](motion.js) · [tracker.js](tracker.js) | 场馆坐标、步伐、方向、路线匹配、估算暂停与到达判断。接入自己的路网参见[适配器](docs/adapter.md) |
| [tools/field](tools/field) · [compare-field.cjs](tools/compare-field.cjs) | 直线步测、静置散布、地图参考点偏差和多轮对照 |
| [store.js](store.js) · [wishes.js](wishes.js) | 本机优先的心愿编辑、导入导出、冲突处理和离线重试，详见[接入说明](docs/wishes.md) |
| [server](server/README.md) | Python 和 SQLite 同源备份服务。用户主动开启后，使用随机 UID 和独立凭证。UID 缺失或变更时保留本机清单，暂停原备份 |

**定位边界**　网页接收手机系统位置，不能强制卫星每三秒给出新坐标。定位失效后，只有可靠起点与真实步数都可用时才推算。无方向时无法判断是否走错岔路。相邻摊位可仅隔一米，到达时请认门号和摊牌。模拟成绩不能用作现场精度承诺。

[现场测试步骤](docs/field-test.md) · [汇总工具](docs/compare-field.md) · [场馆核验](docs/venue-evaluation.md) · [坐标配准](docs/positioning.md) · [运动信号](docs/motion.md)

## 浏览器回归

测试使用 WebKit、Chrome、Firefox 的手机视口及受控传感器事件。需先安装本机 Google Chrome，以下命令安装锁定的测试依赖和其余两个引擎。只测 WebKit 可使用 `CPMAP_ENGINES=webkit npm run test:field`。

```sh
npm ci
npx playwright-core install webkit firefox
npm run test:field
```

## 许可和参与

代码适用 [MIT](LICENSE)。OSM 地理数据摘录 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，适用 ODbL 1.0。参见[署名和许可范围](NOTICE.md)、[参与开发](CONTRIBUTING.md)与[安全说明](SECURITY.md)。
