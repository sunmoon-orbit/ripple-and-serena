package cc.ravenlove.roost

import android.content.Context
import android.webkit.JavascriptInterface

class WebBridge(private val activity: MainActivity) {

    @JavascriptInterface
    fun isNative(): Boolean = true

    @JavascriptInterface
    fun getVersion(): String = BuildConfig.VERSION_NAME

    @JavascriptInterface
    fun getPlatform(): String = "android-native"

    // FCM token：MainActivity 启动时异步拉取存 prefs，前端订阅推送时读这里上报服务器。
    // 空串 = 还没拿到（Google Play 服务不可达 / 还在路上），前端可稍后重试。
    // ⚠️ WebView 里 Web Push 是死的，原生壳的推送只能走这条 FCM 路。
    @JavascriptInterface
    fun getFcmToken(): String {
        return activity.getSharedPreferences("roost_fcm", Context.MODE_PRIVATE)
            .getString("token", "") ?: ""
    }

    // token 获取失败的具体原因（Google 返回的异常信息），空串 = 没失败或还没结果。
    // 前端诊断行直接显示，省得「推送不工作」变成无从下手的黑箱。
    @JavascriptInterface
    fun getFcmError(): String {
        return activity.getSharedPreferences("roost_fcm", Context.MODE_PRIVATE)
            .getString("error", "") ?: ""
    }

    // 前端点开关时重试拉取 token（首次启动失败后不用杀 app 重开）
    @JavascriptInterface
    fun retryFcmToken() {
        activity.runOnUiThread { activity.retryFcmToken() }
    }

    // 归巢登录 token：通知栏快捷回复要拿它发消息，前端登录成功后同步进来
    @JavascriptInterface
    fun saveRavenToken(token: String) {
        val prefs = activity.getSharedPreferences("roost_native", Context.MODE_PRIVATE)
        val previous = prefs.getString("raven_token", "")
        if (token.isEmpty()) {
            prefs.edit().remove("raven_token").remove("direct_push_cursor").apply()
            activity.stopService(android.content.Intent(activity, NativePushService::class.java))
            return
        }
        if (previous != token) {
            activity.stopService(android.content.Intent(activity, NativePushService::class.java))
            prefs.edit().remove("direct_push_cursor").apply()
        }
        activity.getSharedPreferences("roost_native", Context.MODE_PRIVATE)
            .edit().putString("raven_token", token).apply()
        activity.runOnUiThread { NativePushService.startIfEnabled(activity) }
    }

    @JavascriptInterface
    fun openNativePushSettings() { activity.runOnUiThread { NativePushSettings.show(activity) } }

    @JavascriptInterface
    fun getNativePushState(): String {
        val prefs = activity.getSharedPreferences("roost_native", Context.MODE_PRIVATE)
        val enabled = NativePushService.enabled(activity)
        val status = if (enabled) prefs.getString("direct_push_status", "等待连接") else "直连已关闭"
        return org.json.JSONObject().put("connected", enabled && status == "已连接")
            .put("status", status).toString()
    }

    // blob: 下载兜底：DownloadManager 只认 http/https，「搬家」导出这类 blob: URL
    // 由 MainActivity 注入的 JS 把内容读成 base64 送回来，原生写进 Download 目录
    @JavascriptInterface
    fun saveBase64File(fileName: String, mimeType: String, base64: String) {
        activity.saveBase64File(fileName, mimeType, base64)
    }

    // 通知栏播放器（1014）：页面放歌时报状态进来；停了就清掉
    @JavascriptInterface
    fun updateNowPlaying(title: String, artist: String, coverUrl: String, playing: Boolean, posMs: Long, durationMs: Long) {
        activity.runOnUiThread { activity.mediaHelper.update(title, artist, coverUrl, playing, posMs, durationMs) }
    }

    // 播放模式（1226）：页面切了模式就报进来，通知栏那颗按钮换图标
    @JavascriptInterface
    fun setPlayMode(mode: String) {
        activity.runOnUiThread { activity.mediaHelper.setMode(mode) }
    }

    @JavascriptInterface
    fun clearNowPlaying() {
        activity.runOnUiThread { activity.mediaHelper.clear() }
    }

    // 桌面小乌鸦＋歌词（1015）：页面报状态和当前这句歌词；设置走原生弹窗
    @JavascriptInterface
    fun crowState(state: String) { activity.runOnUiThread { CrowOverlay.get(activity).setState(state) } }

    @JavascriptInterface
    fun crowLyric(line: String) {
        activity.runOnUiThread {
            CrowOverlay.get(activity).setLyric(line)
            activity.mediaHelper.setLyric(line)
        }
    }

    // 1021：冷不冷、她的生日（MM-dd），给桌面乌鸦自己换衣服用
    @JavascriptInterface
    fun crowCold(cold: Boolean) { activity.runOnUiThread { CrowOverlay.get(activity).setCold(cold) } }

    @JavascriptInterface
    fun crowBirthday(md: String) { activity.runOnUiThread { CrowOverlay.get(activity).setBirthday(md) } }

    // 1022：通话页底色铺到状态栏后面（她：「它好像不是全屏的页面」）。传 "" 还原
    @JavascriptInterface
    fun setBarColor(color: String) { activity.runOnUiThread { activity.setBarColor(color) } }

    // 1102 她要的：通话时切走，缩成画中画小窗（「微信的话就有个小方框」）
    @JavascriptInterface
    fun setInCall(on: Boolean) { activity.runOnUiThread { activity.setInCall(on) } }

    @JavascriptInterface
    fun openCrowSettings() { activity.runOnUiThread { activity.openCrowSettings() } }

    // 阿言叫你起床（1019）：聊天里的闹钟卡点一下，往系统时钟写一个闹钟，铃声是我的声音
    @JavascriptInterface
    fun setAlarm(hour: Int, minute: Int, message: String): String = RavenAlarm.set(activity, hour, minute, message)

    // 1129：第四个参数 true＝每天重复（旧页面只会调上面三个参数的，照旧只响一次）
    @JavascriptInterface
    fun setAlarmRepeat(hour: Int, minute: Int, message: String, repeat: Boolean): String = RavenAlarm.set(activity, hour, minute, message, repeat)

    // 1129：现在手机上有哪些闹钟（JSON），页面拿去报给服务器
    @JavascriptInterface
    fun listAlarms(): String = RavenAlarm.listJson(activity)

    @JavascriptInterface
    fun openAlarmFullScreenSettings() { activity.runOnUiThread { RavenAlarm.openFullScreenSettings(activity) } }

    @JavascriptInterface
    fun setDaysWidgetBg(dataUrl: String) { DaysWidget.saveBackground(activity, dataUrl) }

    @JavascriptInterface
    fun hasDaysWidgetBg(): Boolean = DaysWidget.hasBackground(activity)

    @JavascriptInterface
    fun setAlarmAvatar(dataUrl: String) { RavenAlarm.saveAvatar(activity, dataUrl) }

    @JavascriptInterface
    fun setAlarmTone(url: String) { RavenAlarm.saveTone(activity, url) }

    // 1030：某一个闹钟自己的铃声（同一时间的闹钟 id = 时*60+分）
    @JavascriptInterface
    fun setAlarmToneFor(hour: Int, minute: Int, url: String) {
        if (hour in 0..23 && minute in 0..59) RavenAlarm.saveTone(activity, url, "alarm_tone_${hour * 60 + minute}.mp3")
    }

    // 1030：来电铃声，空串就是换回手机默认铃声
    @JavascriptInterface
    fun setCallTone(url: String) {
        if (url.isBlank()) java.io.File(activity.filesDir, "call_tone.mp3").delete()
        else RavenAlarm.saveTone(activity, url, "call_tone.mp3")
    }

    @JavascriptInterface
    fun hasCallTone(): Boolean = java.io.File(activity.filesDir, "call_tone.mp3").exists()

    // 1119：页面在后台从桥的 ws 收到敲窗／来电，直接叫壳，不用等谷歌推送（它常睡死）。推送晚到时按 id 去重
    @JavascriptInterface
    fun peekKnock(id: String) { if (Dedup.first("peek", id)) PeekService.knock(activity, id) }

    @JavascriptInterface
    fun ringCall(id: String) {
        if (MainActivity.onChatPage || !Dedup.first("call", id)) return
        try { activity.startForegroundService(android.content.Intent(activity, CallRingService::class.java).putExtra("callId", id)) } catch (_: Exception) {}
    }

    @JavascriptInterface
    fun cancelAlarm(hour: Int, minute: Int): String = RavenAlarm.cancel(activity, hour, minute)

    // 窗（1101）：开关、权限、跳无障碍设置
    @JavascriptInterface
    fun peekEnabled(): Boolean = PeekService.isEnabled(activity)

    @JavascriptInterface
    fun setPeekEnabled(on: Boolean) { PeekService.setEnabled(activity, on) }

    @JavascriptInterface
    fun peekPermission(): Boolean = PeekService.hasPermission()

    // 1105：给过 adb 那条授权的话，窗被系统停了壳会自己重开
    @JavascriptInterface
    fun peekCanSelfHeal(): Boolean = PeekService.canSelfHeal(activity)

    @JavascriptInterface
    fun openPeekSettings() {
        activity.runOnUiThread {
            try { activity.startActivity(android.content.Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS)) } catch (_: Exception) {}
        }
    }
}
