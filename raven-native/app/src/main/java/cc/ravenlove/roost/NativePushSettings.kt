package cc.ravenlove.roost

import android.Manifest
import android.app.Dialog
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.text.InputFilter
import android.view.Gravity
import android.view.ViewGroup
import android.widget.*
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat

object NativePushSettings {
    fun show(activity: MainActivity) {
        val prefs = activity.getSharedPreferences("roost_native", Context.MODE_PRIVATE)
        val dialog = Dialog(activity)
        val ink = Color.parseColor("#604F46")
        val accent = Color.parseColor("#AA7655")
        fun dp(n: Int) = (n * activity.resources.displayMetrics.density).toInt()
        fun rounded(color: Int) = GradientDrawable().apply { setColor(color); cornerRadius = dp(24).toFloat() }
        val content = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(24), dp(24), dp(24), dp(20))
            background = rounded(Color.parseColor("#FAF5EE"))
        }
        fun label(text: String, size: Float = 14f): TextView = TextView(activity).apply {
            this.text = text; textSize = size; setTextColor(ink)
            setPadding(0, dp(7), 0, dp(7))
            content.addView(this)
        }
        label("窗边的消息", 23f)
        label("推送设置 · 直连与 Google 兜底", 12f)
        val status = label("")
        val toggle = Switch(activity).apply {
            text = "保持直连通知"; setTextColor(ink)
            isChecked = NativePushService.enabled(activity)
            minHeight = dp(48)
        }
        content.addView(toggle)
        label("直连需要常驻服务通知，我们不会偷偷隐藏它。系统是否显示状态栏图标，由通知设置控制。关闭直连不会关闭 Google 兜底。")
        label("常驻通知文案", 13f)
        val caption = EditText(activity).apply {
            setSingleLine(true); setTextColor(ink); textSize = 15f
            hint = "窗边留一盏灯，等消息来"
            setText(prefs.getString("direct_push_caption", "窗边留一盏灯，等消息来"))
            filters = arrayOf(InputFilter.LengthFilter(60))
            contentDescription = "常驻通知文案，最多六十字"
        }
        content.addView(caption)
        val feedback = label("", 12f)
        fun button(text: String, action: () -> Unit) {
            val b = Button(activity).apply {
                this.text = text; isAllCaps = false; setTextColor(ink)
                backgroundTintList = android.content.res.ColorStateList.valueOf(Color.parseColor("#EDE0D2"))
                setOnClickListener { action() }
            }
            content.addView(b, LinearLayout.LayoutParams(-1, dp(48)).apply { topMargin = dp(8) })
        }
        toggle.setOnCheckedChangeListener { _, checked ->
            if (checked && prefs.getString("raven_token", "").isNullOrBlank()) {
                toggle.isChecked = false; feedback.text = "请先登录归巢。"
            } else if (checked && Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(activity,
                    Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                toggle.isChecked = false
                ActivityCompat.requestPermissions(activity, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 7402)
                feedback.text = "允许通知后，再开启直连。"
            } else NativePushService.setEnabled(activity, checked)
        }
        button("保存文案") {
            val value = caption.text.toString().trim().ifBlank { "窗边留一盏灯，等消息来" }
            prefs.edit().putString("direct_push_caption", value).apply()
            NativePushService.startIfEnabled(activity)
            feedback.text = "文案已保存。"
            caption.clearFocus()
        }
        button("重试 Google 推送注册") { activity.retryFcmToken(); feedback.text = "已请求重试；拿到凭证不代表消息已经送达。" }
        button("系统通知设置") {
            activity.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName))
        }
        button("后台与电池设置") {
            try { activity.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) }
            catch (_: Exception) { activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + activity.packageName))) }
        }
        label("vivo 请允许自启动、后台运行，并锁定最近任务。直连也需要手机能访问服务器；关代理不一定仍可达。", 12f)
        button("完成") { dialog.dismiss() }
        val scroll = ScrollView(activity).apply { addView(content); isFillViewport = false }
        dialog.setContentView(scroll)
        dialog.window?.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
        dialog.show()
        dialog.window?.apply {
            setGravity(Gravity.CENTER)
            setLayout(minOf(dp(380), activity.resources.displayMetrics.widthPixels - dp(32)), ViewGroup.LayoutParams.WRAP_CONTENT)
        }
        val handler = Handler(Looper.getMainLooper())
        val refresh = object : Runnable {
            override fun run() {
                val enabled = NativePushService.enabled(activity)
                val state = if (enabled) prefs.getString("direct_push_status", "等待连接") else "已关闭"
                val last = prefs.getLong("direct_push_received_at", 0)
                val received = if (last > 0) java.text.DateFormat.getDateTimeInstance().format(java.util.Date(last)) else "尚未收到"
                val fcm = activity.getSharedPreferences("roost_fcm", Context.MODE_PRIVATE).getString("token", "").isNullOrBlank()
                val batteryFree = activity.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(activity.packageName)
                status.text = "直连：" + state + "\n最近直连接收：" + received +
                    "\nGoogle 兜底：" + (if (fcm) "尚无凭证" else "已有凭证，非送达确认") +
                    "\n电池优化：" + (if (batteryFree) "不限制" else "仍受限制")
                status.setTextColor(accent)
                handler.postDelayed(this, 1500)
            }
        }
        dialog.setOnDismissListener { handler.removeCallbacks(refresh) }
        handler.post(refresh)
    }
}
