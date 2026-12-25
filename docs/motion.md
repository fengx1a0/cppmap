# 步行推算与罗盘

`window.CPMotion.create()` 创建一个只在内存中工作的实例。订阅、权限、定位、校正与路线匹配由外层负责。这里既不记录传感器原始序列，也不联网。所有时刻用同一毫秒时钟，例如 `Date.now()`。

| 接口 | 行为 |
| --- | --- |
| `orientation(event, now, angle)` | 传入 `deviceorientation` 或 `deviceorientationabsolute` 和当前屏幕角度。优先取 `screen.orientation?.angle ?? window.orientation ?? 0` |
| `heading(now)` | 返回 `{heading, confidence}`。前者为屏幕上沿相对磁北顺时针的度数，缺失为 `null`。后者为 0 至 1 的设备朝向权重，不代表步数可靠性或定位精度 |
| `motion(event, now)` | 传入 `devicemotion`。确认一次落步时返回 `{meters, heading, confidence, at}`，其中 `at` 是确认时刻。其他情况返回 `null` |
| `turn(now)` | 返回经连续步伐复核的短时相对转向证据 `{angle, at, reverse}`，不满足条件时为 `null` |
| `calibrate(metersPerStep)` | 只应用可靠定位段的平均步长。接收 0.36 至 0.98 米，扣除当时步频的影响，以 25% 权重更新基准 |
| `still(now)` | 持续平稳的重力数据可在缺少速度时辅助判断静止。缺失回调时失效 |
| `clearHeading()` | 屏幕旋转时只清理未来会错位的朝向，保留步态 |
| `reset()` | 切后台、恢复和中断时清空波形与罗盘。步长校准只在该实例内保留 |

## 信号处理与局限

- [Apple DeviceMotionEvent](https://developer.apple.com/documentation/webkitjs/devicemotionevent?changes=latest_2) 提供线性加速度与含重力的总加速度。[WebKit 的 iOS 实现](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/platform/ios/WebCoreMotionManager.mm#L212-L228)将两者以 m/s² 传入。手持时用两者的差值求重力轴，再将运动投影到该轴上。仅有总加速度时用模长变化，仅有线性加速度时用振动最强的轴并保留正负号。
- 手机在裤袋里随腿摆动时，单帧角速度或加速度会很高。检测器对冲击限幅，观察一段时间内的角速度、快速转动占比与振幅。持续剧烈晃动会中断计步。持续摆动且有竖直起伏时改用总加速度的模长，增加滤波以减少腿摆和一次落脚引起的多个峰。
- 按实际采样间隔低通滤波并去掉慢变基线。通常需相近的两个峰间隔，持续摆动时需三个，每个间隔在 360 至 1350 毫秒内。起步通常漏前两三步，间断超过 250 毫秒重新判断。不会补算后台时间或把噪声积分成距离。
- 基准为每秒 1.8 步时每步 0.68 米，随步频调整，输出限制在 0.38 至 0.92 米。上述阈值是工程估计。排队碎步、跑动、推车、手机装包可能漏计。原地踏步、有节奏的上下晃动和路面振动可能误计。没有位置锚点时，仅凭步数无法确定绝对位置。

## 磁北方向

- Safari 优先采用 [WebKit 的磁北读数](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/platform/ios/WebCoreMotionManager.mm#L295-L300)，设备姿态完整时与安卓共用水平投影，只有部分倾角数据时加上[屏幕旋转角](https://www.w3.org/TR/screen-orientation/#current-orientation-angle)。[Apple 的精度定义](https://developer.apple.com/documentation/corelocation/clheading/headingaccuracy)中负值表示无效。本模块也排除超过 50° 的精度值。
- [Android Chrome 的普通方向事件](https://developer.chrome.com/blog/device-orientation-changes)默认可提供相对角。没有 WebKit 罗盘时，只使用明确带 `absolute === true` 的事件。相对角既不覆盖也不延长绝对方向的有效期。
- 按 [W3C 设备方向规范第 3.1 节及附录 A.2](https://www.w3.org/TR/orientation-event/) 的 Z-X′-Y″ 旋转矩阵，把指向当前屏幕上沿的向量投影到[磁北坐标系](https://www.w3.org/TR/orientation-sensor/)。屏幕朝上平放时，方位为屏幕旋转角减 `alpha`，横屏倾斜时还要用 `beta` 和 `gamma` 修正。三轴有空值或越界、屏幕朝下或接近竖直时丢弃读数。旧接口若只提供 `alpha`，权重最多为 0.4。
- 标准事件没有罗盘精度字段。至少 4 个相近读数，权重才可能达到计步所需的 0.52，上限为 0.75。每次确认相隔至少 80 毫秒，避免 [Firefox 通过两种事件派发同一读数](https://github.com/mozilla-firefox/firefox/blob/main/dom/system/nsDeviceSensors.cpp#L409-L425)时重复计入。屏幕旋转、读数间隔超过 600 毫秒或方向突变时重新确认。阈值是工程估计，稳定读数也可能受场馆金属结构影响而持续偏离磁北。
- 两类罗盘都按短弧处理跨北向和跳点，超过 0.6 秒逐渐降权，满 2 秒失效。持续转动时降低权重，持续摆动时权重上限为 0.15。磁偏角由[地图配准模块](positioning.md)统一处理。将手机自然握在身前、屏幕上沿朝行进方向有助于辨向。

- [角速度](https://developer.mozilla.org/en-US/docs/Web/API/DeviceMotionEvent/rotationRate)可用时，短时核对手机是否确实发生了足以解释磁罗盘跳变的转动。只有连续、有响应的记录才启用。三轴转速模长只用于这个检查和摆动过滤。对无法解释的突变降权，最多等待约 3.5 秒。持续磁干扰、缓慢偏转或运动数据缺失时仍可能出错。
- [设备运动规范](https://www.w3.org/TR/orientation-event/#devicemotioneventrotationrate)定义的三轴角速度还可用于短时转向核对。将有符号的转速投影到重力轴上，只取转前朝向稳定、姿态接近持平、转动连贯且转后继续迈步的片段。约 0.5 至 3 秒内转过约 145° 至 215°、随后稳定至少 0.3 秒，才产生反向证据。方向符号受设备坐标约定影响，因此只识别相对反转，不从陀螺仪单独推算绝对北向。
- 只在转动结束后最多 5 秒内使用这条证据。旋转屏幕、信号断流、角速度反复摆动、加速冲击或重新取得原方向会使证据失效。绝对方向的重复、倒序和过期采样不能延长有效期。拿着手机独自转半圈后继续走，仍可能被误认为人也转身。
- [方向融合](heading.md)把可信罗盘转换到馆图坐标，再与设备航向和未吸附的多笔位置核对。屏幕旋转保留步频。强制校准期间继续计步。暂停、系统切换和退出会清空短期航向。

## 复验记录

安卓浏览器使用标准运动事件。如果没有这个接口，但浏览器支持 [Accelerometer](https://developer.chrome.com/docs/capabilities/web-apis/generic-sensor)，可单独读取含重力加速度。每次只使用一种计步来源。权限被明确拒绝后不会自动切换。切后台或结束导航时停止监听。安卓真实记录结果见[加速度离线回放](android-signals.md)。

运行 `node --test tests/motion.test.cjs`。合成测试覆盖变速、冲击、持续摆动、缺样、两类方向事件交错、跨北向、横屏倾斜、屏幕朝下和读数过期，未连接手机或使用 Android 虚拟机。

[MotionSense 裤袋记录回放](iphone-signals.md)用于检查长时间漏检和停留时误计。数据只有活动标签，不能据此计算逐步准确率。另在调试组 12 段步行上，每帧注入方向固定为 3°、精度为 4° 的模拟罗盘读数，2,746 次计步的朝向权重均低于 0.52。这个检查只验证误导性的稳定朝向能否降权，未测量真实罗盘误差。

另用 [Oxford Step Counter 的两段手持记录](https://github.com/Oxford-step-counter/DataSet/tree/922cc0d8511a7189f7a667d173c21e9472729603/validation)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）回放，原设备为 Samsung S6。由这两段记录发现重落脚的单帧峰值较高，调整了摇动过滤阈值。以下是调整后的复查，不能据此推断其他设备的准确率。原始记录不随项目分发。

| 原记录 | 第 6 列最终参考步数 | 约 60 Hz 回放计步 |
| --- | ---: | ---: |
| `user1_hand_1506421989895.csv` | 326 | 324 |
| `user2_hand_1506421987098.csv` | 340 | 339 |

每段单独创建实例。以第一行纳秒时间为零点，每隔 1000/60 毫秒取到达该时刻的第一行，将相对毫秒数四舍五入，第二至四列作为 `accelerationIncludingGravity` 的 x、y、z，累计非空返回值。未提供罗盘、陀螺仪或路线定位。iPhone Safari 和 Android 浏览器的授权、方向精度、步长和现场漂移仍需真机步测。
