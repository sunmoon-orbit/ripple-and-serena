package cc.ravenlove.roost

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.random.Random

class NativePushService : Service() {
    companion object {
        private const val ID = 7401
        private const val CHANNEL = "roost_direct_push"
        fun enabled(context: Context) = context.getSharedPreferences("roost_native", MODE_PRIVATE).getBoolean("direct_push", false)
        fun startIfEnabled(context: Context) {
            if (!enabled(context)) return
            try { context.startForegroundService(Intent(context, NativePushService::class.java)) }
            catch (_: Exception) {
                context.getSharedPreferences("roost_native", MODE_PRIVATE).edit()
                    .putString("direct_push_status", "系统阻止后台启动，请打开归巢").apply()
            }
        }
        fun setEnabled(context: Context, value: Boolean) {
            context.getSharedPreferences("roost_native", MODE_PRIVATE).edit().putBoolean("direct_push", value).apply()
            if (value) startIfEnabled(context) else context.stopService(Intent(context, NativePushService::class.java))
        }
    }

    private val worker = Executors.newSingleThreadScheduledExecutor()
    @Volatile private var stopped = false
    @Volatile private var connection: HttpURLConnection? = null
    private var started = false
    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) { connection?.disconnect() }
        override fun onLost(network: Network) { connection?.disconnect() }
    }

    override fun onCreate() {
        super.onCreate()
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "归巢直连服务", NotificationManager.IMPORTANCE_LOW))
        refreshNotification()
        try { getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(networkCallback) } catch (_: Exception) {}
    }

    private fun refreshNotification() {
        val prefs = getSharedPreferences("roost_native", MODE_PRIVATE)
        val tap = PendingIntent.getActivity(this, ID, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val notification = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification).setContentTitle("归巢直连通知")
            .setContentText(prefs.getString("direct_push_caption", "窗边留一盏灯，等消息来") ?: "窗边留一盏灯，等消息来")
            .setOngoing(true).setContentIntent(tap).setSilent(true).build()
        if (Build.VERSION.SDK_INT >= 34) startForeground(ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        else startForeground(ID, notification)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!enabled(this)) { stopSelf(); return START_NOT_STICKY }
        refreshNotification()
        if (!started) { started = true; worker.execute { connect(0) } }
        return START_STICKY
    }

    private fun status(value: String) {
        getSharedPreferences("roost_native", MODE_PRIVATE).edit().putString("direct_push_status", value).apply()
    }

    private fun connect(failures: Int) {
        if (stopped || !enabled(this)) return
        val prefs = getSharedPreferences("roost_native", MODE_PRIVATE)
        val token = prefs.getString("raven_token", "") ?: ""
        if (token.isBlank()) { status("请先登录归巢"); stopSelf(); return }
        var nextFailures = failures + 1
        try {
            status("正在连接")
            val conn = URL("https://memory.ravenlove.cc/raven/push/native-stream").openConnection() as HttpURLConnection
            connection = conn
            conn.connectTimeout = 15000
            conn.readTimeout = 100000
            conn.instanceFollowRedirects = false
            conn.setRequestProperty("Authorization", "Bearer " + token)
            conn.setRequestProperty("Accept", "text/event-stream")
            prefs.getString("direct_push_cursor", null)?.let { conn.setRequestProperty("Last-Event-ID", it) }
            val code = conn.responseCode
            if (code == 401 || code == 403) {
                status("登录已失效，请重新登录归巢")
                stopSelf()
                return
            }
            check(code == 200) { "stream_unavailable" }
            status("已连接")
            val connectedAt = System.currentTimeMillis()
            conn.inputStream.bufferedReader(Charsets.UTF_8).use { reader ->
                while (!stopped) {
                    val line = reader.readLine() ?: break
                    if (line.startsWith("data: ")) {
                        val obj = JSONObject(line.substring(6))
                        val data = obj.keys().asSequence().associateWith { obj.getString(it) }
                        NativeNotifications(this).deliver(data)
                        val eventId = data["eventId"]
                        if (eventId != null) {
                            check(prefs.edit().putString("direct_push_cursor", eventId)
                                .putLong("direct_push_received_at", System.currentTimeMillis()).commit())
                        }
                    }
                    if (System.currentTimeMillis() - connectedAt > 60000) nextFailures = 0
                }
            }
        } catch (_: Exception) {
            // No URLs, credentials or message bodies in logs/status.
        } finally {
            connection?.disconnect()
            connection = null
        }
        if (!stopped && enabled(this)) {
            status("连接断开，自动重连中")
            val seconds = minOf(60L, 1L shl minOf(nextFailures, 6)) + Random.nextLong(0, 3)
            try { worker.schedule({ connect(nextFailures) }, seconds, TimeUnit.SECONDS) }
            catch (_: java.util.concurrent.RejectedExecutionException) { /* service stopped */ }
        }
    }

    override fun onDestroy() {
        stopped = true
        connection?.disconnect()
        worker.shutdownNow()
        try { getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(networkCallback) } catch (_: Exception) {}
        if (!enabled(this)) status("已关闭")
        super.onDestroy()
    }
    override fun onBind(intent: Intent?): IBinder? = null
}
