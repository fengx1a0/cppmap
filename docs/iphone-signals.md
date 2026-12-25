# iPhone 动作记录回放

用 [MotionSense 原始数据](https://github.com/mmalekzadeh/motion-sense/tree/261cb0d60611a049ab38127738e42cc510ed50f4/data)检查两件事。步行期间，计步器会不会长时间没有输出？坐着或站立期间，计步器会不会继续累加？

## 数据与限制

[作者的采集说明](https://github.com/mmalekzadeh/motion-sense/blob/261cb0d60611a049ab38127738e42cc510ed50f4/README.md)记录了 24 人将 iPhone 放进前裤袋后进行的活动。简介称设备为 iPhone 6s，实验说明写作 iPhone 6，具体型号存疑。原生应用通过 Core Motion 以 50 Hz 记录数据。开始和结束时有取放手机的动作，整段保留。

文件只有活动标签，没有人工逐步标注或实测距离。步行段计步为零提示可能漏检，坐姿或站姿段出现步数提示可能误计。两者均不能直接换算为计步误差率。没有注入罗盘、定位、路线或校准信息。累计步长无法衡量地图上的位置漂移，也无法验证手持使用、现场精度或 Safari 的授权与回调时序。

## 本地复验

从上面的原始数据中取 `A_DeviceMotion_data.zip` 下的 `wlk_7`、`wlk_15`、`std_14` 和 `sit_13`，保留各目录内 `sub_1.csv` 至 `sub_24.csv`。把下列路径替换为解压后的本地目录。脚本仅读本地文件，不下载数据，也不参与页面构建。

```sh
node tests/iphone-signals.cjs /path/to/A_DeviceMotion_data dev
node tests/iphone-signals.cjs /path/to/A_DeviceMotion_data check
```

脚本按 [WebKit 对 Core Motion 的换算](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/platform/ios/WebCoreMotionManager.mm#L212-L228)构造事件。每轴的线性加速度为 `userAcceleration × 9.80665`，含重力加速度为 `(userAcceleration + gravity) × 9.80665`，单位均为 m/s²。角速度从 rad/s 转成 °/s，按 [WebKit 传递的顺序](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/platform/ios/DeviceMotionClientIOS.mm#L90-L115)填入。CSV 只有行号，按每行 20 毫秒推定时刻。每段独立创建 `CPMotion` 实例，累计 `motion()` 的非空返回次数和对应的 `meters`。

## 复核结果

`dev` 使用长程步行、站立、坐姿各 1 至 12 号。复核组 `check` 包含这些活动的 13 至 24 号，另含全部短程步行记录。短程组与调试组有重复参与者。选择分组前已查看旧版的表现，不能视为完全独立的盲测。

用 `git hash-object motion.js` 对照版本。旧版文件哈希前缀为 `97b79e16187a`，新版为 `568251927a56`。下表的秒数为样本数除以 50。零步段表示整段没有确认任何一步。脚本另从每段首帧开始，每 500 帧划分一个互不重叠的 10 秒窗口。`empty` 表示完全没有计步的窗口数，`windows` 是完整窗口数。末尾不足 10 秒的样本仍计入整段步数。

| 分组 | 活动 | 秒数 | 旧版计步 | 新版计步 | 旧版零步段 | 新版零步段 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| dev | 步行 wlk_7 | 1553.68 | 243 | 2746 | 7/12 | 0/12 |
| dev | 站立 std_14 | 735.36 | 0 | 0 | 12/12 | 12/12 |
| dev | 坐姿 sit_13 | 1170.40 | 0 | 0 | 12/12 | 12/12 |
| check | 步行 wlk_7 | 1619.22 | 542 | 2835 | 8/12 | 0/12 |
| check | 步行 wlk_15 | 1305.44 | 223 | 2335 | 19/24 | 0/24 |
| check | 站立 std_14 | 896.86 | 5 | 3 | 9/12 | 11/12 |
| check | 坐姿 sit_13 | 912.02 | 1 | 1 | 11/12 | 11/12 |

复核组的 36 段步行中，整段没有计步的记录从 27 段降至 0 段。273 个完整的步行窗口里，旧版有 223 个没有计步，新版每个窗口都至少有一步。短程步行记录的 65,272 帧里有 19,637 帧的角速度模长超过 155°/s。旧版遇到这样的单帧就会清空步频判断所需的历史，前裤袋中随腿摆动的手机会反复触发这个条件。

复核组的站立和坐姿记录共 1,808.88 秒，旧版输出 6 步，新版输出 4 步。新版这 4 步的累计步长约 2.91 米。停留时仍有误计风险。

数据来源为 Mohammad Malekzadeh、Richard G. Clegg、Andrea Cavallaro 和 Hamed Haddadi 的 [Mobile Sensor Data Anonymization，IoTDI 2019](https://doi.org/10.1145/3302505.3310068)。本次使用的 [GitHub 原仓库许可为 MIT](https://github.com/mmalekzadeh/motion-sense/blob/261cb0d60611a049ab38127738e42cc510ed50f4/LICENSE)，版权归 Mohammad Malekzadeh（2018）。[作者在 Kaggle 发布的版本](https://www.kaggle.com/datasets/malekzadeh/motionsense-dataset)标注为开放数据库许可，内容版权归原作者。项目不分发原始数据。
