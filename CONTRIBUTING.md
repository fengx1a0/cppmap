# 参与开发 · Contributing

欢迎用中文或英文提出问题与改进。先说明手机系统、浏览器版本、视口、前后台状态、定位或运动授权和复现路径。请区分合成测试、浏览器引擎、实体设备和场馆实测。隐私问题参见[安全说明](SECURITY.md)。

1. 换展相关的修改从 `模块分支` 建立主题分支，沿用正在发布的主线版本时从 `main` 开始。
2. 修改定位或存储行为前先为可复现的问题补测试。保持位置与心愿日志隔离。更改分享字典或数据格式时先设计版本兼容和迁移策略。
3. 使用锁文件安装开发依赖。提交前运行 `npm test`、`npm run build` 和 `npm run test:position`。界面或权限变更另跑 `npm run test:field`。
4. 在合并请求中写明改动、验证方法、剩余风险。数值变化需给出同输入前后结果。仅提交有权分享并能按本仓库许可分发的内容，保留第三方来源及授权。
5. 不提交真实用户记录、生产数据库、证书、私钥、浏览器缓存、个人路径、测试输出或未获授权的原版素材。

Contributions are welcome in English or Chinese. Keep changes focused, include regression tests and label synthetic results clearly. Please submit only work you have permission to share under the repository's license.

## 本地预览 · Local preview

`npm start` 用 Node.js 和 Python 标准库构建 CP33 并启动预览。换展时使用 `npm start -- --event demo26`。也可以单独运行以下命令，端口被占用时修改 `--port`。

```sh
python3 tools/build.py
python3 -B tests/serve.py --preview --port 8787
```

打开[本地地图](http://127.0.0.1:8787/cpmap/)或[定位自测页](http://127.0.0.1:8787/cpmap/check/)。服务只监听本机。按 Ctrl+C 停止时会清理预览用的临时备份数据库，浏览器里的心愿仍保留在原站点。

The preview uses Node.js 22.2+ and Python 3.10+ with SQLite. It listens on loopback. Stopping the server clears its temporary backup database. Wish lists in browser storage remain on the original site.

## 构建与复验 · Build and test

开发测试使用 Node.js 22.2+、npm、本机 Google Chrome 和 Playwright 管理的 WebKit、Firefox。先安装锁定的依赖，再按需运行手机端测试。

Use Node.js 22.2+, npm and a local Google Chrome installation. Install the pinned dependencies and browser engines, then run the checks that cover your change.

```sh
npm ci
npx playwright-core install webkit firefox
npm run build
npm test
npm run test:position
```

| 范围 / Scope | 命令 / Commands |
| --- | --- |
| 换展与离线版本 / Event switching | `npm run check:event -- demo26` · `npm run test:events:mobile` |
| 手机布局与系统选择 / Mobile UI | `npm run test:mobile` · `npm run test:system` |
| 路网与起点 / Routing | `npm run test:routes` · `npm run test:origin` |
| 心愿路线 / Multi-stop routes | `npm run test:trips` · `npm run test:route-exchange` |
| 导航与方向 / Navigation | `npm run test:navigation` · `npm run test:heading` · `npm run test:arrow` |
| 校准与行走 / Tracking | `npm run test:calibration` · `npm run test:turns` · `npm run test:walls` |
| 离线与心愿 / Offline use and wish lists | `npm run test:offline-navigation` · `CPMAP_ENGINES=webkit,chromium,firefox npm run test:wishes` |
| 现场验证 / Field testing | `npm run test:venue` · `npm run test:field` |

- `npm run test:position` 复演 [19 种合成定位场景](docs/position-replay.md)。另见[方向误差](docs/heading.md)和[场馆核验](docs/venue-evaluation.md)。浏览器使用模拟的手机尺寸和传感器输入，场馆精度需要现场测量。
- 实测可用 [iPhone 自测页](https://111.229.150.20/cpmap/check/)。按[现场步骤](docs/field-test.md)复制摘要到 Mac 后，运行 `pbpaste | node tools/compare-field.cjs`。见[摘要汇总](docs/compare-field.md)和[定位方案](docs/positioning-plan.md)。
- 默认在本机使用临时数据。用 `CPMAP_URL` 指定有权验收的站点时，保持真实备份写入关闭。需要测试写入时，隔离测试身份并只清理经核验的合成记录。

Browser tests use mobile viewports and synthetic inputs. [Field measurements](docs/field-test.md) are needed to assess accuracy at the venue. Use `CPMAP_URL` only for sites you are authorized to test. Keep backup writes isolated from real accounts.

## 代码结构 · Project layout

| 模块 | 职责 |
| --- | --- |
| `index.html`、`boot.js`、`sw.js`、`tools/build.py` | 启动、单文件打包、版本校验和离线缓存 |
| `venues/necc.json`、`floor.js`、`geo.js` | 常设设施、八馆建筑、门柱与地理配准 |
| `events/<slug>/`、`event.js`、`access.js` | 每场数据、展期、票种、入场图及停车 |
| `map.js`、`routing.js` | 点位、搜索、命中边界、通行限制与路网 |
| `tools/load-event.cjs`、`tools/check-*.cjs`、`tools/places.py` | 数据合并、校验和点位目录生成 |
| `tools/measure/`、`tools/new_event.py` | 离线量点页和场次模板 |
| `drawing.js`、`cards.js`、`app.js` 与样式 | 手势、键盘、地图标注、地点及路线卡 |
| `direction.js`、`location.js`、`motion.js`、`tracker.js`、`navigation-ui.js` | 位置、方向、步数、路线匹配和估算提示 |
| `store.js`、`wishes.js`、`server/` | 心愿单、文字码、本机记录和可选备份 |
| `trip-planner.js`、`trip.js`、`trip.css` | 心愿地点排序、逐站导航和路线卡片 |
| `tools/field/`、`tests/`、`deploy/` | 手机自测、自动回归和发布脚本 |

构建会生成三个公开资源和 `dist/server/` 下的本场备份目录。详见[换展指南](docs/events.md)、[部署与回退手册](deploy/README.md)和[备份接口](server/README.md)。[v1.7.0 校验值](docs/releases/v1.7.0.md)对应历史正式版。模块分支的程序和资源哈希会随构建改变。
