package cc.ravenlove.roost

import android.Manifest
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.widget.Toast
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat

object NativePushSettings {
    fun show(activity: MainActivity) {
        val prefs = activity.getSharedPreferences("roost_native", Context.MODE_PRIVATE)
        val enabled = NativePushService.enabled(activity)
        val status = if (enabled) prefs.getString("direct_push_status", "等待连接") else "已关闭"
        val batteryFree = activity.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(activity.packageName)
        val last = prefs.getLong("direct_push_received_at", 0)
        val received = if (last > 0) java.text.DateFormat.getDateTimeInstance().format(java.util.Date(last)) else "尚未收到"
        AlertDialog.Builder(activity)
            .setTitle("直连通知")
            .setMessage("状态：$status\n最近直连接收：$received\n电池优化：${if (batteryFree) "不限制" else "仍受限制"}\n\n开启后会显示常驻通知，FCM 继续兜底。vivo 请允许归巢自启动、后台高耗电，并在最近任务中锁定。代理分应用时也要允许归巢访问服务器。")
            .setPositiveButton(if (enabled) "关闭直连" else "开启直连") { _, _ ->
                if (!enabled && prefs.getString("raven_token", "").isNullOrBlank()) {
                    Toast.makeText(activity, "请先登录归巢", Toast.LENGTH_LONG).show()
                } else if (!enabled && Build.VERSION.SDK_INT >= 33 &&
                    ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    ActivityCompat.requestPermissions(activity, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 7402)
                    Toast.makeText(activity, "允许通知后，再来开启直连", Toast.LENGTH_LONG).show()
                } else NativePushService.setEnabled(activity, !enabled)
            }
            .setNeutralButton("后台与电池设置") { _, _ ->
                try { activity.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) }
                catch (_: Exception) {
                    activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + activity.packageName)))
                }
            }
            .setNegativeButton("返回", null).show()
    }
}
