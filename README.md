# 逛展地图 · AisleMap

**原版应用「小多web」由多不会（duobuhui）制作。** 逛展地图 AisleMap 由 fengx1a0 改编维护，面向 COMICUP 33 国家会展中心（上海）一层。此为非官方手机平面地图。

[打开 HTTPS 地图](https://111.229.150.20/cpmap/) · [HTTP 入口](http://111.229.150.20/cpmap/) · [iPhone 自测页](https://111.229.150.20/cpmap/check/) · [English](README.en.md) · [MIT 许可证](LICENSE)

本仓库包含线上 CP33 的完整源码。八馆平面、11,586 个固定点位、步行路网、入场指引和心愿单可在浏览器内使用。定位、计步和路线校正都在手机上计算。启用云备份时，Python 服务使用独立的 SQLite 数据库保存心愿。

## 本机运行

需 Python 3.10 或以上版本并支持 SQLite。推荐使用 Node.js 22.2 以上和 npm。

```sh
git clone https://github.com/fengx1a0/cppmap.git
cd cppmap
npm start
```

打开[本地完整地图](http://127.0.0.1:8787/cpmap/)或[本地定位自测](http://127.0.0.1:8787/cpmap/check/)。服务只监听本机，按 Ctrl+C 停止后会清理临时备份数据库。浏览器里的心愿保留在原站点。首次启动只使用标准库。也可直接执行下面两条命令，端口占用时改用其他端口。

```sh
python3 tools/build.py
python3 -B tests/serve.py --preview --port 8787
```

正式上线请按[部署与回退手册](deploy/README.md)配置 HTTPS、备份服务和证书续期。仓库包含部署模板和点位白名单，证书与用户数据由各部署实例自行管理。[核对 v1.5.1 线上构建](docs/releases/v1.5.1.md)。

## 逛展时怎么用

1. 联网打开 HTTPS 页面。看到地图后，当前页面可断网查摊、看入场图、算路线和改心愿。地图说明显示「本版已缓存」后，在浏览器保留缓存期间也能离线重开同一地址。明文 HTTP 入口请保留已打开的页面。
2. 输入摊号、街道、企业名、服务或门牌。支持全角、简写、分馆和类别筛选。普通同人摊号按场地图推算，街道名称不能代替社团名。
3. 在搜索结果、地图详情或心愿单点「去这里」，起点默认填入「当前位置」。允许精确定位后会自动规划。也可先点「路线」再选终点。若无法定位，终点会保留，可重新定位、手选身边的地点或明确选择常服普票入口。
4. 点起点可改选摊位、地标或切回「使用当前位置」。先设起点或按票种选入口时，路线沿用手动选择。点「开始导航」才会持续定位和计步。允许切换 iOS 和安卓。路线支持换向、大路及大门偏好。7.1 馆单向出馆和上海时间 15 点后的西步道分流按图示计算，请遵守现场导流。
5. 实心箭头显示行进方向或手机朝向，空心箭头只指示路线，橙色和虚线圈提示位置需要核对。首页定位后可点「看朝向」，只启用罗盘。导航标题旁显示定位信号。左下角标注圆圈的预估范围。点余程右侧的「强制校准」会重新取定位，结果只显示「校准成功」或「校准失败」。失联时结合步伐和转向短时估算。方向和位置都不可靠时会标明「上次位置」，可以继续走，读数恢复后自动接续。
6. 在心愿单里记备注、标记已逛、按馆筛选。要换浏览器或地址，先在原页面复制以 `CP33.W1.` 开头的分享码，再在新页面选择「粘贴分享码」并确认导入。可选附加备注，已逛状态、设备凭证和旧展品不会随码转移，已有条目不会被覆盖。

## 身份与数据

- 本地编辑无需 UID 或登录。主动开启备份后才生成随机 UID 和独立凭证。服务端保存凭证摘要以及本场心愿、备注、进度、删除版本，不接收定位和运动轨迹。
- UID 消失、变化、绑定冲突或凭证无效时暂停同步，以本地清单为准。选「新建云备份」才会使用新的身份。绑定仍然有效时可恢复丢失的本地记录。断网的改动保存在本机，联网后重试。
- HTTP、HTTPS、不同 IP、浏览器和设备相互隔离。彻底清除站点数据会一并清除本地清单和凭证。云端副本无法通过 UID 单独取回。请另存心愿分享码。浏览器禁止存储时，只能在当前页面保留未保存的改动。

[备份接口及迁移边界](server/README.md) · [导航与权限](docs/navigation.md) · [定位可行性和验收](docs/positioning-plan.md) · [iPhone 实测步骤](docs/field-test.md)

## 开发与复验

手机自动化使用本机 Google Chrome 及 Playwright 管理的 WebKit、Firefox。以下测试默认在本机运行，涉及备份和传感器时使用临时数据库及合成输入。

```sh
npm ci
npx playwright-core install webkit firefox
npm run build
npm test
npm run test:routes
npm run test:mobile
npm run test:navigation
npm run test:origin
npm run test:arrow
npm run test:calibration
npm run test:turns
npm run test:walls
npm run test:offline-navigation
npm run test:heading
npm run test:system
CPMAP_ENGINES=webkit,chromium,firefox npm run test:wishes
npm run test:field
```

- 主页面、离线更新与独立测量页分别输出到 `dist/index.html`、`dist/sw.js`、`dist/check/index.html`。地图界面和运行所需的样式、数据、脚本在构建时内联。
- `node tools/replay-position.cjs` 复算 19 个合成场景。`node tools/replay-heading.cjs` 对比单一来源和多种信号下的[方向误差](docs/heading.md)。`node tools/venue-evaluation.cjs` 核对场馆轴线和门距。iPhone 复制摘要到 Mac 后，运行 `pbpaste | node tools/compare-field.cjs`。见[定位复演](docs/position-replay.md)、[场馆资料](docs/venue-evaluation.md)和[摘要汇总](docs/compare-field.md)。
- 可用 `CPMAP_URL` 指定有权验收的地址。用线上地址运行时，默认跳过真实备份写入。任何启用线上测试写入的操作都要隔离测试身份并只清理经核验的合成记录。浏览器引擎模拟不能代替真机或场馆测量。

## 代码结构

| 模块 | 职责 |
| --- | --- |
| `index.html`、`boot.js`、`sw.js`、`tools/build.py` | 启动、单文件打包、版本校验与离线缓存 |
| `floor.js`、`map.js`、`event.js` | 八馆平面、11,586 个固定点、搜索、路网与场次规则 |
| `drawing.js`、`cards.js`、`app.js` 与样式 | 地图手势、手机键盘、五栏、地点及路线卡 |
| `geo.js`、`direction.js`、`location.js`、`motion.js`、`tracker.js`、`navigation-ui.js` | 位置、方向、步数、路线匹配和估算提示 |
| `store.js`、`wishes.js`、`server/` | 心愿单、文字码、本机记录和可选备份 |
| `tools/field/`、`tests/`、`deploy/` | 手机自测、自动回归和发布脚本 |

## 许可与贡献

所有项目代码均采用 [MIT 许可证](LICENSE)。原版应用为多不会（duobuhui）创作的「小多web」。地理数据来源与第三方资料详见[署名说明](NOTICE.md)。

[参与开发](CONTRIBUTING.md) · [版本说明](CHANGELOG.md) · [安全说明](SECURITY.md)
