# Android 手机加速度离线回放

两组公开记录都只向 [motion.js](../motion.js) 传入 `accelerationIncludingGravity` 和毫秒时刻。每段、每种采样率单独创建 `CPMotion`，累计 `motion()` 的非空返回次数。未提供线性加速度、角速度、罗盘、定位或路线。

**手持时两段计步接近参考值，裤袋中可能严重漏计。** 例如，第二人的后裤袋记录在约 60 Hz 时只计到 143 步，参考为 337 步。使用步行推算时建议自然手持手机。下列数据仅检查计步算法，无法验证 Android 浏览器授权、事件可用性、实际回调频率、方向精度、步长或地图漂移。

## 有独立参考步数的步行记录

[Oxford Step Counter 的采集说明](https://raw.githubusercontent.com/Oxford-step-counter/DataSet/922cc0d8511a7189f7a667d173c21e9472729603/validation/README.md)标明 12 段记录均来自 Samsung S6 的 Android 应用。每段取第 6 列末值作参考。按 [Salvi、Velardo、Brynes 和 Tarassenko 的论文第三节 B](https://ora.ox.ac.uk/objects/uuid%3Ab1b3cf44-8fa6-4866-9408-bb65129340a8/files/m6744fe6db3bc67813ba5f21b223555bc)，鞋内设备通过蓝牙传送落脚信号。第 5 列为原应用算法输出，第 7 列为手机硬件计步，均未使用。

[采集应用选择的传感器](https://github.com/Oxford-step-counter/Step-Counter-Android-Example-App/blob/3efcd5391061bfb54b6c9803981c1725619d282d/app/src/main/java/uk/ac/ox/eng/stepcounter/app/MainActivity.java#L99-L102)是 [Android 的 TYPE_ACCELEROMETER](https://developer.android.com/develop/sensors-and-location/sensors/sensors_motion)。按[写入 CSV 的顺序](https://github.com/Oxford-step-counter/Step-Counter-Android-Example-App/blob/3efcd5391061bfb54b6c9803981c1725619d282d/app/src/main/java/uk/ac/ox/eng/stepcounter/app/MainActivity.java#L264-L275)，第 2 至 4 列直接用作含重力的三轴加速度，单位 m/s²。第 1 列为纳秒时间戳，以首帧为零点，转为毫秒后四舍五入。原频率列逐行回放，其余列从零点起按目标频率等分时间，每个区间只取首帧，保留实际时刻，空区间跳过。

| 携带位置 | 参与者 | 参考步数 | 原频率 | 60 Hz | 30 Hz | 20 Hz |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 手持 | 1 | 326 | 323 | 324 | 323 | 323 |
| 手持 | 2 | 340 | 339 | 339 | 339 | 339 |
| 前裤袋 | 1 | 327 | 305 | 289 | 254 | 199 |
| 前裤袋 | 2 | 343 | 336 | 331 | 279 | 177 |
| 后裤袋 | 1 | 343 | 304 | 303 | 240 | 222 |
| 后裤袋 | 2 | 337 | 156 | 143 | 106 | 101 |
| 臂带 | 1 | 335 | 333 | 334 | 333 | 334 |
| 臂带 | 2 | 343 | 349 | 349 | 346 | 345 |
| 包内 | 1 | 346 | 342 | 341 | 343 | 334 |
| 包内 | 2 | 361 | 364 | 366 | 366 | 365 |
| 挂颈袋 | 1 | 346 | 344 | 344 | 345 | 344 |
| 挂颈袋 | 2 | 360 | 355 | 355 | 354 | 353 |

两段手持数据曾用于[调整摇动过滤阈值](motion.md)，结果只作复查。仅两人参加，整段总步数接近仍可能有漏计与误计相互抵消。

## 静止与步行对照

[Reyes-Ortiz、Anguita、Oneto 和 Parra 发布的 UCI HAPT](https://doi.org/10.24432/C54G7M)包含 30 人在腰间佩戴 [Samsung Galaxy S II 的实验](https://www.youtube.com/watch?v=XOEN9W05_4A)。依照[数据说明](https://archive.ics.uci.edu/dataset/341/smartphone+based+recognition+of+human+activities+and+postural+transitions)，从 `RawData/labels.txt` 取全部平地步行、坐姿、站立和卧姿段。起止行按 1 开始、两端都包含处理。原始 `acc_*.txt` 每行间隔 20 毫秒，每轴乘 9.80665 将 g 转成 m/s²。未拼接重叠的特征窗口。

| 活动 | 片段数 | 时长（秒） | 算法计步 | 零步段 |
| --- | ---: | ---: | ---: | ---: |
| 步行 | 127 | 2441.82 | 3472 | 3 |
| 坐姿 | 120 | 2533.54 | 1 | 119 |
| 站立 | 120 | 2762.10 | 1 | 119 |
| 卧姿 | 120 | 2737.30 | 5 | 115 |

静态姿势共 8032.94 秒，输出 7 步，提示可能误计。3 段步行完全没有计步，分别持续 11.66、17.90 和 19.04 秒。活动标签由录像标注，缺少逐步参考，不能据此计算计步准确率。每段从空状态开始，也未检验从步行转为停留时的计步。

## 本地复验

在项目根目录执行。正式版复验时 `git hash-object motion.js` 的前缀为 `72166096f8a2`。两组数据均采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 许可，原始记录不随项目分发。脚本只读本地文件，省略第二个路径可单独复验 Oxford 数据。

```sh
samples=$(mktemp -d)
curl -fL 'https://codeload.github.com/Oxford-step-counter/DataSet/zip/922cc0d8511a7189f7a667d173c21e9472729603' -o "$samples/oxford.zip"
unzip -q -j "$samples/oxford.zip" '*/validation/*.csv' -d "$samples/validation"
curl -fL 'https://archive.ics.uci.edu/static/public/341/smartphone+based+recognition+of+human+activities+and+postural+transitions.zip' -o "$samples/hapt.zip"
unzip -q "$samples/hapt.zip" 'RawData/acc_*.txt' 'RawData/labels.txt' -d "$samples"
node tests/android-signals.cjs "$samples/validation" "$samples/RawData"
```
