package cc.ravenlove.roost

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Bundle
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import androidx.core.app.NotificationCompat
import androidx.media.app.NotificationCompat.MediaStyle
import kotlinx.coroutines.*
import java.net.URL

// 通知栏播放器（1014，从言叽搬来）：页面里放歌时把歌名、封面、播放状态报进来，
// 通知栏和锁屏显示上一首／暂停／下一首／停止，按下去回调页面里的 window.__roostMediaAction。
// 和言叽不同的地方：按钮不再借 Activity 中转（安卓 12 起拦「通知跳板」），
// 广播直接找到活着的这个 helper 调回调。
class MediaNotificationHelper(private val context: Context) {

    companion object {
        private const val CHANNEL_ID = "roost_media"
        private const val NOTIFICATION_ID = 7
        // 歌词胶囊（1015，试验）：另一条普通通知，带安卓 16「实时更新」的申请，系统肯的话会挂成状态栏上的小胶囊
        private const val LYRIC_CHANNEL_ID = "roost_lyric"
        private const val LYRIC_NOTIFICATION_ID = 8
        const val ACTION_PLAY = "cc.ravenlove.roost.MEDIA_PLAY"
        const val ACTION_PAUSE = "cc.ravenlove.roost.MEDIA_PAUSE"
        const val ACTION_STOP = "cc.ravenlove.roost.MEDIA_STOP"
        const val ACTION_NEXT = "cc.ravenlove.roost.MEDIA_NEXT"
        const val ACTION_PREV = "cc.ravenlove.roost.MEDIA_PREV"
        // 播放模式（1226 她要的）：点一下换一种，顺序 → 列表循环 → 单曲循环 → 随机；真正的切换在页面里做
        const val ACTION_MODE = "cc.ravenlove.roost.MEDIA_MODE"
        private const val CUSTOM_MODE = "mode"

        @Volatile var instance: MediaNotificationHelper? = null
    }

    private val nm = context.getSystemService(NotificationManager::class.java)
    private val session = MediaSessionCompat(context, "RoostMusic").apply { isActive = true }
    private var coverBitmap: Bitmap? = null
    private var lastCoverUrl: String? = null
    private var lastTitle = ""
    private var lastArtist = ""
    private var lastPlaying = false
    private var lastLyric = ""
    private var lastPosMs = 0L
    private var lastDurationMs = 0L
    // 页面报进来的当前模式：seq / loop / one / shuffle
    var playMode = "seq"
        private set
    private val prefs = context.getSharedPreferences("roost_crow", Context.MODE_PRIVATE)
    var chipEnabled: Boolean
        get() = false   // 1101 她的原子岛不显示，整个关掉；旧包里勾过的也不再算数
        set(v) { prefs.edit().putBoolean("chip", v).apply(); if (!v) nm.cancel(LYRIC_NOTIFICATION_ID) else showLyricChip() }
    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    var onAction: ((String) -> Unit)? = null

    init {
        instance = this
        createChannel()
        session.setCallback(object : MediaSessionCompat.Callback() {
            override fun onPlay() { onAction?.invoke("play") }
            override fun onPause() { onAction?.invoke("pause") }
            override fun onStop() { onAction?.invoke("stop") }
            override fun onSkipToNext() { onAction?.invoke("next") }
            override fun onSkipToPrevious() { onAction?.invoke("prev") }
            override fun onSeekTo(pos: Long) { onAction?.invoke("seek:$pos") }
            override fun onCustomAction(action: String?, extras: Bundle?) { if (action == CUSTOM_MODE) onAction?.invoke("mode") }
        })
    }

    fun update(title: String, artist: String, coverUrl: String, playing: Boolean, posMs: Long, durationMs: Long) {
        lastTitle = title; lastArtist = artist; lastPlaying = playing
        lastPosMs = posMs; lastDurationMs = durationMs
        pushPlaybackState()
        setMetadata(durationMs)
        showNotification()
        showLyricChip()

        if (coverUrl.isNotEmpty() && coverUrl != lastCoverUrl) {
            lastCoverUrl = coverUrl
            scope.launch {
                try {
                    val bm = URL(coverUrl).openStream().use { BitmapFactory.decodeStream(it) }
                    withContext(Dispatchers.Main) {
                        coverBitmap = bm
                        setMetadata(durationMs)
                        showNotification()
                    }
                } catch (_: Exception) {}
            }
        } else if (coverUrl.isEmpty()) {
            lastCoverUrl = null; coverBitmap = null
        }
    }

    // 当前这一句歌词（1015）：通知栏那行字跟着走，顺带塞进 ticker——有的系统会把 ticker 放到状态栏上
    fun setLyric(line: String) {
        if (line == lastLyric) return
        lastLyric = line
        if (lastTitle.isNotEmpty()) showNotification()
        showLyricChip()
    }

    private fun showLyricChip() {
        if (!chipEnabled || !lastPlaying || lastLyric.isBlank()) { nm.cancel(LYRIC_NOTIFICATION_ID); return }
        val contentIntent = PendingIntent.getActivity(
            context, 7002,
            Intent(context, MainActivity::class.java).apply { flags = Intent.FLAG_ACTIVITY_SINGLE_TOP },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val extras = Bundle().apply {
            putBoolean("android.requestPromotedOngoing", true)      // Notification.EXTRA_REQUEST_PROMOTED_ONGOING（API 36）
            putCharSequence("android.shortCriticalText", lastLyric.take(8))  // 胶囊里放得下的那几个字
        }
        val n = NotificationCompat.Builder(context, LYRIC_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(lastLyric)
            .setContentText(listOf(lastTitle, lastArtist).filter { it.isNotEmpty() }.joinToString(" · "))
            .setTicker(lastLyric)
            .setContentIntent(contentIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .addExtras(extras)
            .build()
        nm.notify(LYRIC_NOTIFICATION_ID, n)
    }

    fun dispatch(action: String) { onAction?.invoke(action) }

    fun setMode(mode: String) {
        val m = if (mode in listOf("seq", "loop", "one", "shuffle")) mode else "seq"
        if (m == playMode) return
        playMode = m
        if (lastTitle.isNotEmpty()) { pushPlaybackState(); showNotification() }
    }

    private fun modeIcon() = when (playMode) {
        "loop" -> R.drawable.ic_mode_loop
        "one" -> R.drawable.ic_mode_one
        "shuffle" -> R.drawable.ic_mode_shuffle
        else -> R.drawable.ic_mode_seq
    }

    private fun modeLabel() = when (playMode) {
        "loop" -> "列表循环"
        "one" -> "单曲循环"
        "shuffle" -> "随机播放"
        else -> "顺序播放"
    }

    // 安卓 13 起系统的媒体卡片按 PlaybackState 画按钮，模式按钮得作为 CustomAction 放进去才看得到
    private fun pushPlaybackState() {
        val state = if (lastPlaying) PlaybackStateCompat.STATE_PLAYING else PlaybackStateCompat.STATE_PAUSED
        session.setPlaybackState(
            PlaybackStateCompat.Builder()
                .setActions(
                    PlaybackStateCompat.ACTION_PLAY or PlaybackStateCompat.ACTION_PAUSE or
                    PlaybackStateCompat.ACTION_PLAY_PAUSE or PlaybackStateCompat.ACTION_STOP or
                    PlaybackStateCompat.ACTION_SEEK_TO or
                    PlaybackStateCompat.ACTION_SKIP_TO_NEXT or PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
                )
                .addCustomAction(PlaybackStateCompat.CustomAction.Builder(CUSTOM_MODE, modeLabel(), modeIcon()).build())
                .setState(state, lastPosMs, if (lastPlaying) 1f else 0f)
                .build()
        )
    }

    fun clear() {
        nm.cancel(NOTIFICATION_ID)
        nm.cancel(LYRIC_NOTIFICATION_ID)
        lastLyric = ""
        session.setPlaybackState(PlaybackStateCompat.Builder().setState(PlaybackStateCompat.STATE_NONE, 0, 0f).build())
    }

    fun release() {
        clear()
        session.release()
        scope.cancel()
        if (instance === this) instance = null
    }

    private fun setMetadata(durationMs: Long) {
        session.setMetadata(
            MediaMetadataCompat.Builder()
                .putString(MediaMetadataCompat.METADATA_KEY_TITLE, lastTitle)
                .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, lastArtist)
                .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, "归巢")
                .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, durationMs)
                .apply { coverBitmap?.let { putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, it) } }
                .build()
        )
    }

    private fun createChannel() {
        val ch = NotificationChannel(CHANNEL_ID, "正在播放", NotificationManager.IMPORTANCE_LOW).apply {
            description = "听歌时显示歌名和控制按钮"
            setShowBadge(false)
        }
        nm.createNotificationChannel(ch)
        nm.createNotificationChannel(NotificationChannel(LYRIC_CHANNEL_ID, "歌词胶囊", NotificationManager.IMPORTANCE_DEFAULT).apply {
            description = "试验：放歌时把当前歌词挂到状态栏"
            setShowBadge(false); setSound(null, null); enableVibration(false)
        })
    }

    private fun showNotification() {
        val contentIntent = PendingIntent.getActivity(
            context, 7001,
            Intent(context, MainActivity::class.java).apply { flags = Intent.FLAG_ACTIVITY_SINGLE_TOP },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val playPause = if (lastPlaying)
            NotificationCompat.Action(android.R.drawable.ic_media_pause, "暂停", pending(ACTION_PAUSE))
        else
            NotificationCompat.Action(android.R.drawable.ic_media_play, "播放", pending(ACTION_PLAY))
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(lastTitle)
            .setContentText(if (lastLyric.isNotBlank()) lastLyric else lastArtist)
            .setSubText(if (lastLyric.isNotBlank()) lastArtist else null)
            .setTicker(lastLyric.ifBlank { null })
            .setContentIntent(contentIntent)
            .setLargeIcon(coverBitmap)
            .addAction(NotificationCompat.Action(android.R.drawable.ic_media_previous, "上一首", pending(ACTION_PREV)))
            .addAction(playPause)
            .addAction(NotificationCompat.Action(android.R.drawable.ic_media_next, "下一首", pending(ACTION_NEXT)))
            .addAction(NotificationCompat.Action(modeIcon(), modeLabel(), pending(ACTION_MODE)))
            .addAction(NotificationCompat.Action(android.R.drawable.ic_menu_close_clear_cancel, "停止", pending(ACTION_STOP)))
            .setStyle(MediaStyle().setMediaSession(session.sessionToken).setShowActionsInCompactView(0, 1, 2))
            .setOngoing(lastPlaying)
            .setSilent(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .build()
        nm.notify(NOTIFICATION_ID, notification)
    }

    private fun pending(action: String): PendingIntent {
        val intent = Intent(context, MediaActionReceiver::class.java).apply { this.action = action }
        return PendingIntent.getBroadcast(context, action.hashCode(), intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
}
