package cc.ravenlove.yanji

import android.content.Context

/**
 * 同一条推送可能先走原生直连、又被 FCM 兜底送来（或断线重连后回放），按服务端给的 eventId 去重。
 * 持久化在 SharedPreferences，最近 600 个（服务端回放窗口最多 500 条，要覆盖得住）；没有 eventId 的消息（老后端）不去重，照常弹。
 */
object NativePushDedupe {
    private const val PREFS = "yanji_push_dedupe"
    private const val KEY = "recent"
    private const val MAX = 600

    private fun load(context: Context) = context.applicationContext
        .getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "").orEmpty()
        .split('\n').filter { it.isNotEmpty() }

    private val lock = Any()

    /**
     * 查重 → 弹窗 → 记录，整个过程在同一把进程内的锁里（FCM 服务和原生直连在同一进程，共用它），
     * 否则两条通道可能同时查到「没见过」各弹一次。show 抛错或记录失败返回 false（调用方别推进游标，
     * 重试时通知 id 由 eventId 决定，会覆盖同一条而不是再弹一条）。没有 eventId 时直接弹，返回 true。
     */
    fun once(context: Context, eventId: String?, show: () -> Unit): Boolean = synchronized(lock) {
        if (seen(context, eventId)) return@synchronized true   // 已经处理过：对游标来说算成功
        show()
        eventId.isNullOrBlank() || remember(context, eventId)
    }

    /** 见过这条吗（只查不记）。没有 eventId 的老消息一律当没见过。 */
    fun seen(context: Context, eventId: String?): Boolean =
        !eventId.isNullOrBlank() && load(context).contains(eventId)

    /** 弹窗成功之后再记，弹窗抛错时重试不会被吞掉。返回是否真的写入了存储。 */
    fun remember(context: Context, eventId: String?): Boolean {
        if (eventId.isNullOrBlank()) return false
        val recent = load(context)
        if (recent.contains(eventId)) return true
        val next = (recent + eventId).takeLast(MAX)
        return context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putString(KEY, next.joinToString("\n")).commit()
    }
}
