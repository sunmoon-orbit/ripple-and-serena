package cc.ravenlove.roost

import android.content.Context
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class RoostFCMService : FirebaseMessagingService() {
    companion object { const val KEY_REPLY = NativeNotifications.KEY_REPLY }

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        getSharedPreferences("roost_fcm", Context.MODE_PRIVATE)
            .edit().putString("token", token).remove("error").apply()
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        val data = message.data.toMutableMap()
        if (!data.containsKey("title")) message.notification?.title?.let { data["title"] = it }
        if (!data.containsKey("body")) message.notification?.body?.let { data["body"] = it }
        NativeNotifications(this).deliver(data)
    }
}
