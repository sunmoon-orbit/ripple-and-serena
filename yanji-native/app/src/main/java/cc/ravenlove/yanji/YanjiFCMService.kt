package cc.ravenlove.yanji

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.net.Uri
import androidx.core.app.NotificationCompat
import androidx.core.app.RemoteInput
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class YanjiFCMService : FirebaseMessagingService() {

    companion object {
        internal const val CHANNEL_ID = "yanji_chat"
        // ⚠️ 渠道一旦建出来，设置就被系统冻结了，代码里再改也不生效——
        // 所以每次改渠道属性都必须换新 id，并把旧的删掉。v3（0804）= 加 bypassDnd。
        internal const val CHANNEL_CALL = "yanji_call_v4"
        internal const val CHANNEL_CALL_BASIC = "yanji_call_v4_basic"
        const val CALL_NOTIFICATION_ID = 99
        const val KEY_REPLY = "key_quick_reply"   // MainActivity 从 intent 里取回复文字时要用
        const val DIAGNOSTICS_PREFS = "yanji_diagnostics"
        const val CALL_CHANNEL_PROBLEM = "call_channel_problem"
    }

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        // 先持久化；用户已开启推送时原生端立即补传，WebView 下次启动仍会再做一次幂等兜底。
        NativeFcmTokenSync.recordToken(this, token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        YanjiNotifier(this).handleData(message.data, message.notification?.title, message.notification?.body)
    }
}
