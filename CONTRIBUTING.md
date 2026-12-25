# 参与开发 · Contributing

欢迎用中文或英文提出问题与改进。先说明手机系统、浏览器版本、视口、前后台状态、定位或运动授权和复现路径。请区分合成测试、浏览器引擎、实体设备和场馆实测。隐私问题参见[安全说明](SECURITY.md)。

1. 从 `main` 建立主题分支，每个变更尽量只解决一个问题。
2. 修改定位或存储行为前先为可复现的问题补测试。保持位置与心愿日志隔离。更改分享字典或数据格式时先设计版本兼容和迁移策略。
3. 使用锁文件安装开发依赖。提交前运行 `npm test`、`npm run build` 和 `npm run test:position`。界面或权限变更另跑 `npm run test:field`。
4. 在合并请求中写明改动、验证方法、剩余风险。数值变化需给出同输入前后结果。仅提交有权分享并能按本仓库许可分发的内容，保留第三方来源及授权。
5. 不提交真实用户记录、生产数据库、证书、私钥、浏览器缓存、个人路径、测试输出或未获授权的原版素材。

Contributions are welcome in English or Chinese. Keep changes focused, include regression tests and label synthetic results clearly. Please submit only work you have permission to share under the repository's license.
