# 虚构走廊与定位回放

[示例适配器](../examples/corridor.cjs) 只描述一个没有障碍的正方形。起点在 `[0, 0]`，门牌在 `[20, 0]`，终点在 `[40, 0]`。场地没有真实墙体、出入口或通行规则，**禁止用于现场导航**。

在项目根目录运行以下命令。只使用 Node.js 内置模块，无需网络、场次文件或设备权限。

```sh
node examples/replay.cjs
node --test tests/location.test.cjs tests/navigation-example.test.cjs
```

## 示例怎样计算误差

[回放程序](../examples/replay.cjs) 设定 30 秒匀速走完 40 米。每秒生成 50 个加速度样本，行走时竖直振动频率为 2 Hz。只有 `CPMotion` 识别出一步，程序才调用 `CPTracker.step`。静止对照只输入重力。所有数据均为合成值，没有录制手机读数。

从第 0 秒到第 30 秒，每 3 秒用 `CPGeo.unproject` 构造一笔模拟系统定位，标称精度为 4 米。程序在这 11 个时点比较跟踪器位置 `state.p` 与预设真值的平面距离，报告算术平均值和最大值。偏移可能触发重算路线，重算后的 `progress` 从零开始，不能当作全程距离。

- 固定偏移组沿前进方向加 20 米。确认组在首笔定位前 1 毫秒调用 `manual`。两组使用同一段合成波形。确认组短期内拒绝与起点推算冲突的读数，继续用步数估算。
- 断讯组在第 9 至 21 秒跳过五笔定位，继续计步并按相同时间点评分。第 24 秒恢复无偏移定位。报告中的采纳比例只统计实际传入的定位。
- 此处没有转弯、手机晃动、磁场干扰或随机漂移。理想读数恢复后可以恰好落在真值上。结果只能用于回归测试，不能外推到真机、其他步态或真实场地。

## 适配器接口

`CPTracker.create(M, K, CPGeo)` 和 `CPLocation.create(M, K, update)` 共用场地接口。坐标 `[x, y]` 以米计，向右、向下为正。时间戳为 Unix 毫秒。`M.screen.rotation` 可选，用度数表示应用自身的屏幕旋转。

| 接口 | 返回值与约定 |
| --- | --- |
| `K.zoneAt(x, y)` | 场外返回 0。跟踪器将 1 至 8 分作独立区域，大于 8 的区域可相互匹配。本例只有区域 1。 |
| `M.nav.footprint()` | 返回 `{n, mid, unit, pass}`。方格边长为 `unit` 米，索引 `pass[j*n+i]` 对应 `[(i-mid)*unit, (j-mid)*unit]`，非零表示可通行。 |
| `clear(p, margin)`、`nearest(p)` | 前者检查点及周围净距，后者在可接入路网时返回有效点，否则返回 `null`。下列方法也都属于 `M.nav`。 |
| `validLeg(a, b)`、`straight(a, b, margin)` | 分别判断路段是否允许通行、直线是否有足够净距。仅因示例为无障碍凸区域，才可以只检查端点。 |
| `location(x, y)`、`restricted(from, to)` | 返回临时位置名称、是否受通行规则限制。 |
| `route(from, to, preference)` | 接收含 `at` 坐标的点，支持临时起点。无法规划则返回 `null`。 |

路线包含 `from`、`to`、`preference`、`points`、`lens`、`dist` 和 `stops`。`points` 至少有两个点，`lens` 是从 0 递增到总长度 `dist` 的对应累计里程。`stops` 按里程排列，每项含 `{kind, p, d, label}`，其中 `kind: 'door'` 支持按门牌确认位置。终点的 `k` 影响到达判定，例如摊位 `booth` 需要核对标识。
