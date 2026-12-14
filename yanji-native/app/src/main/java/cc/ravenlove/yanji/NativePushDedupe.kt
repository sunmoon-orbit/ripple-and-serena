package cc.ravenlove.yanji

import android.content.Context

/**
 * 同一条推送可能先走原生直连、又被 FCM 兜底送来（或断线重连后回放），按服务端给的 eventId 去重。
 * 持久化在 SharedPreferences，最近 64 个；没有 eventId 的消息（老后端）不去重，照常弹。
 */
object NativePushDedupe {
    private const val PREFS = "yanji_push_dedupe"
    private const val KEY = "recent"
    private const val MAX = 64

    /** 第一次见到返回 true（该弹），见过返回 false（别弹）。 */
    @Synchronized
    fun firstTime(context: Context, eventId: String?): Boolean {
        if (eventId.isNullOrBlank()) return true
        val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val recent = prefs.getString(KEY, "").orEmpty().split('\n').filter { it.isNotEmpty() }
        if (recent.contains(eventId)) return false
        val next = (recent + eventId).takeLast(MAX)
        prefs.edit().putString(KEY, next.joinToString("\n")).commit()
        return true
    }
}
