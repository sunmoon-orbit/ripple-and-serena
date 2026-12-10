# 归巢直连推送：待复核，未部署

分支 shell-push，工作副本 /tmp/raven-shell-push。不要直接重启桥或合 main。
本分支推送只触发 roost-push-check.yml 的 Kotlin 编译，不生成或发布 APK。
原有 roost-native.yml 在合 main 后才构建正式包。

## 架构与文件

- 统一发信入口仍为 moon-memory/routes/push.js 的 broadcastPush。
- 将 raven-bridge/integration/native-push-feed.js 复制为记忆库根目录的 native-push-feed.js，
  再应用同目录 moon-native-push.patch。这些是待应用补丁，尚未改动记忆库。
- 新表 native_push_events：保存最多 500 条、最长六小时的待补发事件；
  来电/敲窗仍使用原来 40 秒 TTL，过期不补发。事件正文受现有私有数据库/备份权限保护。
- 事件流和 FCM 共用 eventId/sentAt/expiresAt；同发、手机持久去重。
- 记忆库 /push/native-stream 沿用现有 requireBearer；桥 /raven/push/native-stream
  仅接受归巢 Bearer 凭据（不接受 URL query token），每 45 秒复核撤销状态。
- 桥仅向固定 localhost 上游转发，断连关闭上游；心跳 45 秒。
- NativePushService：用户手动开启的 specialUse 前台服务，常驻通知，
  100 秒读超时，指数退避上限约一分钟，网络切换断开旧连接并重连。
- NativeNotifications：FCM/直连共用现有通知、快捷回复、来电与敲窗处理。
- PushReceipt：SharedPreferences 持久去重，最多 1000 个 ID，保留一天。
- 首页「直连通知设置」只在支持该功能的新壳中显示，默认关闭。
  展示连接状态、最近直连接收时间，提供后台/电池设置入口。
- 开机/打开归巢时仅在用户已开启时恢复；停止应用或 vivo 强杀仍可能中断。

## 复核与上线顺序

1. 审桥和壳代码，再在记忆库允许的开发工作副本应用补丁。
   记忆库目录存在其他未完成改动，因此本次不碰生产或那批改动。
2. 检查 Caddy 的 /raven/* 路由覆盖新流接口且未缓冲 SSE。
3. 先上线记忆库，再上线桥；匿名 GET 必须返回 401。
4. 在终端已有有效凭据的情况下使用 curl -N，Authorization 走 header；
   禁止把真实 token 粘到圆桌、提交或日志。样例只用占位符：
   curl -N -H 'Authorization: Bearer <本机凭据>' https://<归巢域名>/raven/push/native-stream
5. 确认获得 : connected 和每 45 秒一次 : heartbeat，再合主仓 main 构建正式 APK。
   分支编译检查使用公开占位图标、不读取任何私有图标/签名，不发布安装包。

## 验证

离线测试：node --test raven-bridge/test/native-push.test.js raven-bridge/integration/native-push-feed.test.js。
后一个测试需要通过 NODE_PATH 指向记忆库开发目录现有 node_modules（better-sqlite3），不新增桥生产依赖。
覆盖跨通道 ID 一致、言叽隔离、数据库重开后补发、游标续传、过期丢弃、
匿名 localhost 访问拒绝、上游认证转发与非法游标拒绝。
完整桥回归已通过 106 项。

真机：升级后登录归巢、开启直连通知，确认常驻通知和「已连接」；
固定网络分别测前台/后台/锁屏通知；双通道并发只弹一次；
切 Wi-Fi/移动网络及代理，验证重连和补发；
断网超过 40 秒的来电/敲窗不得补响；
关直连后不再自启，FCM 保留；撤销登录后流被关闭。
vivo 需允许自启动、后台高耗电、锁定最近任务；代理分应用必须包含归巢。
Doze/厂商强杀和网络不可达仍可能延迟，不能保证所有待机状态实时送达。
Android 官方 specialUse 说明：
https://developer.android.com/develop/background-work/services/fgs/service-types#special-use

## 尚待确认

- CI Kotlin 编译已通过：https://github.com/sunmoon-orbit/ripple-and-serena/actions/runs/48643354623
- 待复核部署及真机测试。
- 用户睡眠/勿扰模式仍可压制提醒，直连不会绕过。
- 持久 ID 去重与本地系统通知不是数据库原子事务；强杀发生在两者之间仍有极小丢失窗口。
- 复用现有点击行为（打开归巢）和快捷回复；没有新增跳转语义。
