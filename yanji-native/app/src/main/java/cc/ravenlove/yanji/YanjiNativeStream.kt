package cc.ravenlove.yanji

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import kotlin.random.Random

/**
 * 言叽的原生直连通道：订阅 moon-memory 的 /push/native-stream?app=yanji（SSE）。
 * 连着的时候服务端只走这条；连不上/断了，服务端自动改走 FCM 兜底（见 routes/push.js）。
 * 跟着 KeepAliveService 活，受「推送已开启」开关管（跟 FCM token 上传同一个开关）。
 * 没有送达回执：连接活着只说明近期可写，不说明手机一定收到，所以 FCM 兜底和 eventId 去重要一起用。
 */
class YanjiNativeStream(context: Context) {
    private val app = context.applicationContext
    private val worker: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor()
    @Volatile private var stopped = false
    @Volatile private var started = false
    @Volatile private var connection: HttpURLConnection? = null
    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) { connection?.disconnect() }
        override fun onLost(network: Network) { connection?.disconnect() }
    }

    fun ensureStarted() {
        if (started || stopped) return
        started = true
        try { app.getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(networkCallback) } catch (_: Exception) {}
        worker.execute { connect(0) }
    }

    fun stop() {
        stopped = true
        connection?.disconnect()
        worker.shutdownNow()
        try { app.getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(networkCallback) } catch (_: Exception) {}
    }

    private fun pushEnabled(): Boolean =
        app.getSharedPreferences("yanji_fcm", Context.MODE_PRIVATE).getBoolean("enabled", false)

    private fun reschedule(failures: Int) {
        if (stopped) return
        val seconds = minOf(60L, 1L shl minOf(failures, 6)) + Random.nextLong(0, 3)
        try { worker.schedule({ connect(failures) }, seconds, TimeUnit.SECONDS) }
        catch (_: java.util.concurrent.RejectedExecutionException) { /* stopped */ }
    }

    private fun connect(failures: Int) {
        if (stopped) return
        val native = app.getSharedPreferences("yanji_native", Context.MODE_PRIVATE)
        val baseUrl = NativeMoonEndpoint.normalize(native.getString("moon_base_url", null))
        val token = native.getString("moon_token", "").orEmpty()
        // 没开推送、或还没拿到地址/钥匙：不连，隔一阵再看（开关打开时 KeepAliveService.start 会再叫一次）
        if (!pushEnabled() || baseUrl == null || token.isBlank()) { reschedule(6); return }
        var nextFailures = failures + 1
        try {
            val conn = URL("$baseUrl/push/native-stream?app=yanji").openConnection() as HttpURLConnection
            connection = conn
            conn.connectTimeout = 15000
            conn.readTimeout = 100000          // 服务端 45s 一次心跳，100s 没动静就当断了
            conn.instanceFollowRedirects = false
            conn.setRequestProperty("Authorization", "Bearer $token")
            conn.setRequestProperty("Accept", "text/event-stream")
            native.getString("push_cursor", null)?.let { conn.setRequestProperty("Last-Event-ID", it) }
            val code = conn.responseCode
            if (code == 401 || code == 403) { nextFailures = 6; return }
            check(code == 200) { "stream_unavailable" }
            val connectedAt = System.currentTimeMillis()
            conn.inputStream.bufferedReader(Charsets.UTF_8).use { reader ->
                while (!stopped && pushEnabled()) {
                    val line = reader.readLine() ?: break
                    if (line.startsWith("data: ")) {
                        val obj = JSONObject(line.substring(6))
                        val data = obj.keys().asSequence().associateWith { obj.optString(it) }
                        YanjiFCMService.deliver(app, data)
                        data["eventId"]?.let { native.edit().putString("push_cursor", it).commit() }
                    }
                    if (System.currentTimeMillis() - connectedAt > 60000) nextFailures = 0
                }
            }
        } catch (_: Exception) {
            // 日志里不放地址、钥匙、消息正文
        } finally {
            connection?.disconnect()
            connection = null
            reschedule(nextFailures)
        }
    }
}
