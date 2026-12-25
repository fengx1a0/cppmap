# 安全与隐私 · Security

维护范围为最新发布版本。请勿在公开 Issue 中贴设备凭证、完整分享码、定位记录、数据库、网络请求头或用户备注。发现安全问题时请优先使用仓库 Security 页提供的私密报告入口。若未启用，可开一个只请求私密联系渠道的 Issue，等维护者回应后再发送细节。请仅在自己控制的本地实例中使用合成数据复现。

- 设备编号只标识一份备份。独立随机凭证能访问对应记录，须与密码一样保护。不要把凭证放进 URL。服务端可读取备注，云端备份不提供端到端加密。
- 正式部署应通过 HTTPS、同源反代、请求限流和最小文件权限保护服务。示例服务只绑定回环地址。不要将示例数据库、点位表或分享码混用到已有站点。
- 定位与运动数据在前台处理。站点可暂存地图平面位置于浏览器会话中。独立自测页仅在内存里保存本轮明细。主动复制的摘要会暴露所选门号和相对偏移。请检查后再分享。

Use synthetic inputs on a local instance. Report issues privately through the repository's Security tab if enabled. Otherwise request a private contact channel without posting sensitive details. Never include credentials or personal traces in a public report.
