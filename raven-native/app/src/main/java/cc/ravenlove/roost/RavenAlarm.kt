package cc.ravenlove.roost

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import org.json.JSONObject
import java.util.Calendar

// 阿言叫你起床（1019 她要的：午睡、早上都能用）：聊天里我发一张闹钟卡，她点一下就定上。
// 第一版是往 vivo 系统时钟写闹钟，闹钟设上了，可它不认别的 app 递过去的铃声，响的是默认铃。
// 所以改成归巢自己当闹钟：AlarmManager.setAlarmClock 到点叫醒 AlarmReceiver →
// AlarmService 前台放我的声音（res/raw/crow_alarm.mp3，走闹钟音量，静音也响）→ 全屏 AlarmActivity。
// 定过的闹钟记在 prefs，重启手机后 AlarmReceiver 收到开机广播再挂回去。
object RavenAlarm {
    private const val PREFS = "roost_alarms"
    const val SNOOZE_ID = 24 * 60

    // 返回 "ok" 或者出错原因，页面拿来显示
    fun set(ctx: Context, hour: Int, minute: Int, message: String, repeat: Boolean = false): String {
        if (hour !in 0..23 || minute !in 0..59) return "时间不对"
        val cal = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, hour); set(Calendar.MINUTE, minute)
            set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
        }
        if (cal.timeInMillis <= System.currentTimeMillis()) cal.add(Calendar.DAY_OF_MONTH, 1)
        val id = hour * 60 + minute   // 同一个时间再定一次就是覆盖
        val msg = message.ifBlank { "阿言叫你起床" }.take(60)
        return try {
            schedule(ctx, id, cal.timeInMillis, msg)
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString(id.toString(), JSONObject().put("at", cal.timeInMillis).put("msg", msg).put("repeat", repeat).toString()).apply()
            if (canFullScreen(ctx)) "ok" else "ok-nofs"
        } catch (e: SecurityException) {
            "系统不让定准点闹钟，要在设置里给归巢开「闹钟和提醒」权限"
        } catch (e: Exception) { e.message ?: "设不上" }
    }

    fun schedule(ctx: Context, id: Int, at: Long, msg: String) {
        val am = ctx.getSystemService(AlarmManager::class.java)
        val fire = PendingIntent.getBroadcast(ctx, id,
            Intent(ctx, AlarmReceiver::class.java).putExtra("id", id).putExtra("msg", msg),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val show = PendingIntent.getActivity(ctx, id, Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        am.setAlarmClock(AlarmManager.AlarmClockInfo(at, show), fire)
    }

    // 安卓 14 起「全屏通知」要单独给；没给的话闹钟照响、照有通知按钮，只是锁屏上不弹整页（1019 她测出来的）
    fun canFullScreen(ctx: Context): Boolean =
        if (android.os.Build.VERSION.SDK_INT >= 34) ctx.getSystemService(android.app.NotificationManager::class.java).canUseFullScreenIntent() else true

    fun openFullScreenSettings(ctx: Context) {
        val i = if (android.os.Build.VERSION.SDK_INT >= 34)
            Intent(android.provider.Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, android.net.Uri.parse("package:" + ctx.packageName))
        else Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:" + ctx.packageName))
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try { ctx.startActivity(i) } catch (_: Exception) {
            ctx.startActivity(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:" + ctx.packageName)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    // 闹钟页上的头像：页面把她在归巢给我设的头像（data: URL）送进来，存一份本地文件，响的时候不用网
    fun saveAvatar(ctx: Context, dataUrl: String) {
        val f = java.io.File(ctx.filesDir, "alarm_avatar.img")
        if (!dataUrl.startsWith("data:image")) { f.delete(); return }
        try { f.writeBytes(android.util.Base64.decode(dataUrl.substringAfter(","), android.util.Base64.DEFAULT)) } catch (_: Exception) {}
    }

    // 铃声从服务器拿（1030）：以前烤死在 res/raw 里，换一首就得重新装包。设闹钟时网页把地址递过来，
    // 这里先下到临时文件、下完整了再换上；断网或下坏了就留着上一首，再没有就用包里那首。
    // 1030 她要「午睡 good afternoon、平常小提醒别的声音」「来电也能用歌」：同一个下载器存成不同的文件，
    // alarm_tone.mp3 是兜底，alarm_tone_<id>.mp3 是某一个闹钟自己的，call_tone.mp3 是来电铃声
    fun toneFile(ctx: Context, id: Int) = java.io.File(ctx.filesDir, "alarm_tone_$id.mp3")

    fun saveTone(ctx: Context, url: String, name: String = "alarm_tone.mp3") {
        if (!url.startsWith("https://") && !url.startsWith("http://")) return
        Thread {
            val tmp = java.io.File(ctx.filesDir, "$name.tmp")
            try {
                val c = java.net.URL(url).openConnection() as java.net.HttpURLConnection
                c.connectTimeout = 10000; c.readTimeout = 20000
                if (c.responseCode == 200) {
                    c.inputStream.use { inp -> tmp.outputStream().use { inp.copyTo(it) } }
                    if (tmp.length() > 10_000) tmp.renameTo(java.io.File(ctx.filesDir, name))
                }
                c.disconnect()
            } catch (_: Exception) {} finally { tmp.delete() }
        }.start()
    }

    fun cancel(ctx: Context, hour: Int, minute: Int): String {
        val id = hour * 60 + minute
        val pi = PendingIntent.getBroadcast(ctx, id, Intent(ctx, AlarmReceiver::class.java),
            PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE)
        if (pi != null) { ctx.getSystemService(AlarmManager::class.java).cancel(pi); pi.cancel() }
        forget(ctx, id)
        return "ok"
    }

    fun snooze(ctx: Context, msg: String, fromId: Int = -1) {
        // 再睡十分钟也响原来那段
        try { if (fromId >= 0 && fromId != SNOOZE_ID && toneFile(ctx, fromId).exists()) toneFile(ctx, fromId).copyTo(toneFile(ctx, SNOOZE_ID), true) else toneFile(ctx, SNOOZE_ID).delete() } catch (_: Exception) {}
        try { schedule(ctx, SNOOZE_ID, System.currentTimeMillis() + 10 * 60_000L, msg) } catch (_: Exception) {}
    }

    fun forget(ctx: Context, id: Int) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(id.toString()).apply()
    }

    // 1129 每天重复：响过以后，重复的闹钟挂到明天同一时间，不重复的忘掉（她要的「像系统闹钟那样选只响一次还是每天」）
    fun onFired(ctx: Context, id: Int) {
        val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val raw = p.getString(id.toString(), null)
        try {
            val o = if (raw != null) JSONObject(raw) else null
            if (o != null && o.optBoolean("repeat", false) && id != SNOOZE_ID) {
                val next = nextOccurrence(id / 60, id % 60)
                schedule(ctx, id, next, o.optString("msg"))
                p.edit().putString(id.toString(), o.put("at", next).toString()).apply()
                return
            }
        } catch (_: Exception) {}
        forget(ctx, id)
    }

    private fun nextOccurrence(hour: Int, minute: Int): Long {
        val cal = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, hour); set(Calendar.MINUTE, minute); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
        }
        if (cal.timeInMillis <= System.currentTimeMillis() + 1000) cal.add(Calendar.DAY_OF_MONTH, 1)
        return cal.timeInMillis
    }

    // 页面把当前有哪些闹钟报给服务器，我才看得到、才能叫它取消：[{h,m,msg,repeat,at}]
    fun listJson(ctx: Context): String {
        val arr = org.json.JSONArray()
        for ((k, v) in ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).all) {
            try {
                val id = k.toInt(); if (id == SNOOZE_ID) continue
                val o = JSONObject(v as String)
                arr.put(JSONObject().put("h", id / 60).put("m", id % 60).put("msg", o.optString("msg")).put("repeat", o.optBoolean("repeat", false)).put("at", o.optLong("at")))
            } catch (_: Exception) {}
        }
        return arr.toString()
    }

    // 开机以后挂回去；已经过了点的丢掉（重复的挪到下一次）
    fun rescheduleAll(ctx: Context) {
        val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        for ((k, v) in p.all) {
            try {
                val o = JSONObject(v as String)
                val at = o.getLong("at")
                if (at > now) schedule(ctx, k.toInt(), at, o.optString("msg"))
                else if (o.optBoolean("repeat", false) && k.toInt() != SNOOZE_ID) {
                    val next = nextOccurrence(k.toInt() / 60, k.toInt() % 60)
                    schedule(ctx, k.toInt(), next, o.optString("msg"))
                    p.edit().putString(k, o.put("at", next).toString()).apply()
                } else p.edit().remove(k).apply()
            } catch (_: Exception) { p.edit().remove(k).apply() }
        }
    }
}
