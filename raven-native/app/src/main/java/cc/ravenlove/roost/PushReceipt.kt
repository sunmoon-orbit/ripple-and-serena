package cc.ravenlove.roost

import android.content.Context
import org.json.JSONObject

// Persistent across process death: a delayed FCM copy must not notify a second time.
object PushReceipt {
    @Synchronized fun claim(context: Context, id: String): Boolean {
        val prefs = context.getSharedPreferences("roost_push_receipts", Context.MODE_PRIVATE)
        val saved = try { JSONObject(prefs.getString("seen", "{}") ?: "{}") } catch (_: Exception) { JSONObject() }
        val now = System.currentTimeMillis()
        val keys = saved.keys().asSequence().toList()
        for (key in keys) if (now - saved.optLong(key) > 86400000L) saved.remove(key)
        if (saved.has(id)) return false
        saved.put(id, now)
        while (saved.length() > 1000) {
            val oldest = saved.keys().asSequence().minByOrNull { saved.optLong(it) } ?: break
            saved.remove(oldest)
        }
        check(prefs.edit().putString("seen", saved.toString()).commit()) { "receipt_store_failed" }
        return true
    }
    @Synchronized fun forget(context: Context, id: String) {
        val prefs = context.getSharedPreferences("roost_push_receipts", Context.MODE_PRIVATE)
        val saved = try { JSONObject(prefs.getString("seen", "{}") ?: "{}") } catch (_: Exception) { return }
        saved.remove(id)
        prefs.edit().putString("seen", saved.toString()).commit()
    }
}
