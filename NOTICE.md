# 署名与资料来源 · Notices

**原版应用「小多web」，原版作者多不会（duobuhui）。** 逛展地图 AisleMap 由 fengx1a0 维护。感谢原作者为找摊和步行路线提供的基础与设计。项目为独立改编的非官方工具。项目名称、活动名称、品牌和场馆名称仅用于说明来源及适用场景。

**Original application “小多web” by 多不会 (duobuhui).** AisleMap is maintained by fengx1a0. The original application's interface, catalog and routing implementation are outside this repository. No authorization or endorsement by the event or venue is implied.

## 代码范围

- 本仓库的独立实现及文档按 [MIT](LICENSE) 提供。线上 CP33 地图另含原版界面、场次资料和路网。这些内容没有随仓库分发，本仓库的许可不涵盖它们。引用和超链接不改变被引用资料的权利归属。
- 场馆坐标和测试使用部分公开地理数据，© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)。节点摘录适用 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)，包括 `tools/venue-evaluation.cjs`、坐标测试和文档中的 OSM 记录。使用这些数据时请保留署名和对应许可。有关节点版本、筛选及坐标变换见[地图配准](docs/positioning.md)和[场馆核验](docs/venue-evaluation.md)。
- [国家会展中心（上海）](https://www.neccsh.com/cecsh/tzhsyt/index.jhtml)与[进博会示意图](https://www.ciie.org/resource/static/zbh/default/assets-2025/download/PDF/2025CIIEOn-SiteTranslationServicePointsDiagramEn.pdf#page=2)用于核对尺寸和门号。自测页的门中心是模型参考点。项目不附图纸、品牌素材或原图。
- [MotionSense](docs/iphone-signals.md) 和[安卓数据来源](docs/android-signals.md)的回放脚本只处理使用者自行提供的本地数据，不附原始数据集。来源、作者与适用条款见相应文档。
- 开发测试依赖 [Playwright Core](https://github.com/microsoft/playwright/blob/main/LICENSE)，适用 Apache-2.0。浏览器二进制文件、Node.js 和 Python 均未打包分发。自测页运行时无需第三方脚本。

The MIT grant covers the code and documentation authored for this distribution. OpenStreetMap data excerpts are © OpenStreetMap contributors, available under ODbL 1.0. External publications, trademarks and third-party datasets retain their respective terms.
