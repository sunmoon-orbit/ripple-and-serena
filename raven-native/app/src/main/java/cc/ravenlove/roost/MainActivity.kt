package cc.ravenlove.roost

import android.Manifest
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
import android.view.View
import android.webkit.*
import android.widget.FrameLayout
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.graphics.ColorUtils
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    lateinit var mediaHelper: MediaNotificationHelper
    private lateinit var splash: FrameLayout
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var cameraPhotoUri: Uri? = null
    private var pendingAudioPermission: PermissionRequest? = null

    companion object {
        // 正在前台、而且开着聊天页（/raven/ 或 index.html）：我打来的电话由网页弹，壳不响（1022）
        @Volatile var onChatPage = false
        private const val FILE_CHOOSER_CODE = 1001
        private const val CAMERA_PHOTO_CODE = 1002
        private const val CAMERA_PHOTO_PERM_CODE = 1003
        private const val NOTIFICATION_PERM_CODE = 1002
        private const val AUDIO_PERM_CODE = 1003
        // 阿颖装的 PWA 入口就是 home.html（0702 确认），原生壳保持一致
        const val ROOST_URL = "https://memory.ravenlove.cc/raven/home.html"
    }

    // 网页铺不到状态栏那条（内容区让出了系统栏的边距），那一条露的是窗口底色。
    // 通话这种整页的界面让网页把自己的底色告诉壳，壳把内容区底色设成它，图标深浅跟着变；"" 还原成原来的样子。
    private var barLightDefault: Boolean? = null
    fun setBarColor(color: String) {
        val root = findViewById<View>(android.R.id.content)
        val ctl = WindowCompat.getInsetsController(window, window.decorView)
        if (barLightDefault == null) barLightDefault = ctl.isAppearanceLightStatusBars
        val c = try { if (color.isBlank()) null else android.graphics.Color.parseColor(color) } catch (e: Exception) { null }
        if (c == null) {
            root.background = null
            ctl.isAppearanceLightStatusBars = barLightDefault ?: false
            ctl.isAppearanceLightNavigationBars = barLightDefault ?: false
            return
        }
        root.setBackgroundColor(c)
        val light = ColorUtils.calculateLuminance(c) > 0.5
        ctl.isAppearanceLightStatusBars = light
        ctl.isAppearanceLightNavigationBars = light
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content)) { v, insets ->
            val sys = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.setPadding(sys.left, sys.top, sys.right, sys.bottom)
            insets
        }

        splash = findViewById(R.id.splash)
        webView = findViewById(R.id.webview)
        WebView.setWebContentsDebuggingEnabled(true)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true          // ⚠️ 聊天记录/便签/待办全在 localStorage，关掉这条等于清空
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode = WebSettings.LOAD_DEFAULT
            databaseEnabled = true
            setSupportMultipleWindows(false)
            userAgentString = "$userAgentString RoostNative/1.0"
        }

        webView.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                pageUrl = url ?: ""
                updateChatFlag()
                refreshPalette()
                splash.animate().alpha(0f).setDuration(400).withEndAction {
                    splash.visibility = View.GONE
                }.start()
            }

            // 1023 她嫌安卓自带的「Webpage not available」丑：主页面加载失败就换成壳里自己的离线页，
            // 网回来离线页自己跳回原地址（地址放在 # 后面带过去）。图片、接口这些子请求失败不管。
            override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame != true) return
                val failed = request.url?.toString() ?: return
                if (failed.startsWith("file:///android_asset/")) return
                // 1030：把错误原因带过去显示（ERR_PROXY_CONNECTION_FAILED / ERR_NAME_NOT_RESOLVED…），她截图就能分清是代理还是没网
                val why = "${error?.errorCode ?: ""} ${error?.description ?: ""}".trim()
                view?.loadUrl("file:///android_asset/offline.html?e=" + Uri.encode(why) + "#" + Uri.encode(failed))
            }

            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url?.toString() ?: return false
                if (url.startsWith("file:///android_asset/")) return false
                if (url.startsWith("https://memory.ravenlove.cc/") ||
                    url.startsWith("https://sunmoon-orbit.github.io/")) {
                    return false
                }
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                return true
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            // ⚠️ 不实现这个方法，页面里的 <input type=file> 点了毫无反应——
            // 「搬家」的导入、聊天里的发图都靠它（0723 言叽同款）
            override fun onShowFileChooser(
                view: WebView?, callback: ValueCallback<Array<Uri>>?,
                params: FileChooserParams?
            ): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                // 1219 她要的「归巢里直接拍照」：页面 <input capture> 时直接开相机，不再绕去相册
                if (params?.isCaptureEnabled == true && params.acceptTypes.any { it.startsWith("image") }) {
                    if (ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) openCamera()
                    else ActivityCompat.requestPermissions(this@MainActivity, arrayOf(Manifest.permission.CAMERA), CAMERA_PHOTO_PERM_CODE)
                    return true
                }
                val intent = params?.createIntent() ?: return false
                startActivityForResult(intent, FILE_CHOOSER_CODE)
                return true
            }

            // 网页里的 alert / confirm / prompt 也换成同一张卡（不接管的话是系统白框，顶上还写着网址）
            override fun onJsAlert(view: WebView?, url: String?, message: String?, result: JsResult?): Boolean {
                if (result == null || isFinishing) return false
                ThemedDialog(this@MainActivity, cachedPalette).show(body = message ?: "") { result.confirm() }
                return true
            }

            override fun onJsConfirm(view: WebView?, url: String?, message: String?, result: JsResult?): Boolean {
                if (result == null || isFinishing) return false
                ThemedDialog(this@MainActivity, cachedPalette).show(body = message ?: "", negative = "取消") { ok ->
                    if (ok) result.confirm() else result.cancel()
                }
                return true
            }

            override fun onJsPrompt(view: WebView?, url: String?, message: String?, defaultValue: String?, result: JsPromptResult?): Boolean {
                if (result == null || isFinishing) return false
                val d = ThemedDialog(this@MainActivity, cachedPalette)
                val field = d.input(defaultValue ?: "")
                d.show(body = message ?: "", content = field, negative = "取消") { ok ->
                    if (ok) result.confirm(field.text.toString()) else result.cancel()
                }
                return true
            }

            // 1201：摄像头也走这里（手势圣诞树）。网页要的资源映射到系统权限，缺哪个申请哪个，回来再一起 grant
            override fun onPermissionRequest(request: PermissionRequest?) {
                request?.let {
                    val need = mutableListOf<String>()
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE in it.resources) need += Manifest.permission.RECORD_AUDIO
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE in it.resources) need += Manifest.permission.CAMERA
                    val missing = need.filter { p ->
                        ContextCompat.checkSelfPermission(this@MainActivity, p) != PackageManager.PERMISSION_GRANTED
                    }
                    if (missing.isEmpty()) {
                        runOnUiThread { it.grant(it.resources) }
                    } else {
                        pendingAudioPermission?.deny()
                        pendingAudioPermission = it
                        ActivityCompat.requestPermissions(this@MainActivity, missing.toTypedArray(), AUDIO_PERM_CODE)
                    }
                }
            }
        }

        // WebView 不自带下载能力，Content-Disposition: attachment 的响应会被直接吞掉，
        // 必须用 DownloadListener 转交系统 DownloadManager。
        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            // ⚠️ blob: 是页面内存里的对象，DownloadManager 只认 http/https（0723 言叽备份导出踩中）。
            // 「搬家」导出走的正是 blob:，没有这段兜底 = 点了导出什么也不发生。
            // 兜底做法：回页面里把 blob 读成 base64，经 JS 桥送回原生落盘。
            if (url.startsWith("blob:")) {
                val guessed = Uri.decode(URLUtil.guessFileName(url, contentDisposition, mimeType))
                val js = """
                    (function() {
                      fetch('$url').then(function(r){ return r.blob() }).then(function(b){
                        var fr = new FileReader();
                        fr.onload = function(){ RoostNative.saveBase64File('$guessed', b.type || '$mimeType', fr.result.split(',')[1] || '') };
                        fr.onerror = function(){ RoostNative.saveBase64File('', '', '') };
                        fr.readAsDataURL(b);
                      }).catch(function(){ RoostNative.saveBase64File('', '', '') });
                    })()
                """.trimIndent()
                runOnUiThread { webView.evaluateJavascript(js, null) }
                return@setDownloadListener
            }
            // 外站链接和打包下载点（/raven/download/）交给浏览器（1014 她说系统下载器慢、看不到进度，1015 做）；
            // 浏览器开不了再退回系统下载器。别的站内文件照旧走系统下载器
            val u = Uri.parse(url)
            if (u.host != "memory.ravenlove.cc" || (u.path ?: "").startsWith("/raven/download/")) {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE))
                    Toast.makeText(this, "交给浏览器下载了", Toast.LENGTH_SHORT).show()
                    return@setDownloadListener
                } catch (_: Exception) {}
            }
            try {
                val request = DownloadManager.Request(Uri.parse(url)).apply {
                    setMimeType(mimeType)
                    addRequestHeader("User-Agent", userAgent)
                    val fileName = Uri.decode(URLUtil.guessFileName(url, contentDisposition, mimeType))
                    setTitle(fileName)
                    setDescription("归巢文件下载")
                    setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
                }
                (getSystemService(DOWNLOAD_SERVICE) as DownloadManager).enqueue(request)
                Toast.makeText(this, "开始下载，去通知栏或 Download 文件夹找", Toast.LENGTH_SHORT).show()
            } catch (e: Exception) {
                Toast.makeText(this, "下载失败: ${e.message}", Toast.LENGTH_LONG).show()
            }
        }

        // 通知栏播放器（1014）：按钮回调页面里的 window.__roostMediaAction
        mediaHelper = MediaNotificationHelper(this)
        mediaHelper.onAction = { action ->
            runOnUiThread {
                webView.evaluateJavascript("window.__roostMediaAction && window.__roostMediaAction('$action')", null)
            }
        }
        webView.addJavascriptInterface(WebBridge(this), "RoostNative")
        webView.loadUrl(ROOST_URL)

        requestNotificationPermission()
        fetchFcmToken()
        checkUpdate()
        handleShareIntent(intent)
        handleAnswerIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleShareIntent(intent)
        handleAnswerIntent(intent)
    }

    private var pageUrl = ""
    private var resumed = false
    private fun updateChatFlag() {
        val path = android.net.Uri.parse(pageUrl).path ?: ""
        onChatPage = resumed && (path == "/raven/" || path == "/raven" || path.endsWith("/raven/index.html"))
    }
    override fun onResume() { super.onResume(); NativePushService.startIfEnabled(this); resumed = true; PeekService.healAsync(this); BatteryReport.report(this, "open"); DaysWidget.refreshAll(this); updateChatFlag(); CallRingService.stop(this); refreshPalette() }
    override fun onPause() { super.onPause(); resumed = false; updateChatFlag() }

    // 通话画中画（1102）：通话开着时切到后台或别的 app，归巢缩成一个小窗，点一下回来。
    // 小窗也算看得见，麦克风不会被系统掐掉。安卓 12+ 用 autoEnter（手势上划也能进），旧的在 onUserLeaveHint 里手动进。
    private var inCall = false
    private fun pipParams(): android.app.PictureInPictureParams? {
        if (Build.VERSION.SDK_INT < 26) return null
        val b = android.app.PictureInPictureParams.Builder().setAspectRatio(android.util.Rational(1, 1))
        if (Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(inCall).setSeamlessResizeEnabled(false)
        return b.build()
    }
    private fun canPip() = Build.VERSION.SDK_INT >= 26 &&
        packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
    fun setInCall(on: Boolean) {
        inCall = on
        if (canPip()) try { setPictureInPictureParams(pipParams()!!) } catch (_: Exception) {}
        // 小窗里挂了电话：通话页已经收了，小窗也别留着
        if (!on && Build.VERSION.SDK_INT >= 26 && isInPictureInPictureMode) moveTaskToBack(false)
    }
    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (inCall && canPip() && Build.VERSION.SDK_INT < 31) try { enterPictureInPictureMode(pipParams()!!) } catch (_: Exception) {}
    }
    override fun onPictureInPictureModeChanged(isInPip: Boolean, newConfig: android.content.res.Configuration) {
        super.onPictureInPictureModeChanged(isInPip, newConfig)
        webView.evaluateJavascript("window.rvPip && rvPip($isInPip)", null)
    }

    // 来电页点了接听：开着聊天页就直接接，不然带着 ?answer= 打开聊天页
    private fun handleAnswerIntent(intent: Intent?) {
        val id = intent?.getStringExtra("answerCall") ?: return
        intent?.removeExtra("answerCall")
        if (!id.matches(Regex("[a-z0-9]{1,24}"))) return
        webView.post {
            val path = android.net.Uri.parse(webView.url ?: "").path ?: ""
            if (path == "/raven/" || path == "/raven" || path.endsWith("/raven/index.html"))
                webView.evaluateJavascript("window.rvAnswerCall && rvAnswerCall('$id')", null)
            else webView.loadUrl("https://memory.ravenlove.cc/raven/?answer=$id")
        }
    }

    private fun handleShareIntent(intent: Intent?) {
        if (intent?.action != Intent.ACTION_SEND) return
        val type = intent.type ?: return
        if (type.startsWith("text/")) {
            val text = intent.getStringExtra(Intent.EXTRA_TEXT) ?: return
            webView.post {
                val escaped = text.replace("\\", "\\\\").replace("'", "\\'").replace("\n", "\\n")
                webView.evaluateJavascript("window.__roostShareText && window.__roostShareText('$escaped')", null)
            }
        }
    }

    // blob: 下载兜底的落盘端：WebBridge.saveBase64File 转进来
    fun saveBase64File(fileName: String, mimeType: String, base64: String) {
        if (base64.isEmpty()) {
            runOnUiThread { Toast.makeText(this, "导出失败：没读到文件内容", Toast.LENGTH_LONG).show() }
            return
        }
        Thread {
            try {
                val bytes = android.util.Base64.decode(base64, android.util.Base64.DEFAULT)
                val mime = mimeType.ifEmpty { "application/octet-stream" }
                // blob: URL 猜不出真名（download 属性传不进 DownloadListener），退到时间戳名
                val name = if (fileName.isNotEmpty() && !fileName.startsWith("downloadfile")) fileName
                else "归巢搬家-" + java.text.SimpleDateFormat("yyyyMMdd-HHmmss", java.util.Locale.US).format(java.util.Date()) + ".json"
                if (Build.VERSION.SDK_INT >= 29) {
                    val values = android.content.ContentValues().apply {
                        put(android.provider.MediaStore.Downloads.DISPLAY_NAME, name)
                        put(android.provider.MediaStore.Downloads.MIME_TYPE, mime)
                    }
                    val uri = contentResolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                        ?: throw Exception("系统拒绝创建文件")
                    contentResolver.openOutputStream(uri)?.use { it.write(bytes) } ?: throw Exception("打不开输出流")
                } else {
                    val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                    java.io.File(dir, name).writeBytes(bytes)
                }
                runOnUiThread { Toast.makeText(this, "已存到 Download/$name", Toast.LENGTH_LONG).show() }
            } catch (e: Exception) {
                runOnUiThread { Toast.makeText(this, "导出失败: ${e.message}", Toast.LENGTH_LONG).show() }
            }
        }.start()
    }

    fun retryFcmToken() = fetchFcmToken()

    private fun fetchFcmToken() {
        val prefs = getSharedPreferences("roost_fcm", Context.MODE_PRIVATE)
        try {
            com.google.firebase.messaging.FirebaseMessaging.getInstance().token
                .addOnSuccessListener { token -> prefs.edit().putString("token", token).remove("error").apply() }
                .addOnFailureListener { e ->
                    // 失败原因写 prefs，前端诊断行直接显示（SERVICE_NOT_AVAILABLE = 网络不通等）
                    prefs.edit().putString("error", (e.message ?: e.toString()).take(200)).apply()
                }
        } catch (e: Exception) {
            // Google Play 服务不可用（缺 GMS / 初始化失败等）
            prefs.edit().putString("error", (e.message ?: e.toString()).take(200)).apply()
        }
    }

    // 弹窗前去页面读当前调色盘：--surface（半透明的话叠在 --bg 上）、--text、--text-dim、--accent
    private val PALETTE_JS = """(function(){try{var cs=getComputedStyle(document.documentElement),v=function(n){return cs.getPropertyValue(n).trim()};
var el=document.createElement('i');document.body.appendChild(el);
var rgb=function(c){if(!c)return[];el.style.color='';el.style.color=c;return (getComputedStyle(el).color.match(/[\d.]+/g)||[]).map(Number)};
var bg=rgb(v('--bg')),sf=rgb(v('--surface')||v('--bg')),tx=rgb(v('--text')),ac=rgb(v('--accent')),dm=rgb(v('--text-dim'));el.remove();
if(bg.length<3||sf.length<3||tx.length<3||ac.length<3)return null;
var a=sf.length>3?sf[3]:1,b=bg.length>3?bg[3]:1;if(b<0.5)return null;
var h=function(c){return '#'+c.slice(0,3).map(function(x){return Math.round(x).toString(16).padStart(2,'0')}).join('')};
var paper=[0,1,2].map(function(i){return sf[i]*a+bg[i]*(1-a)});
return [h(paper),h(tx),h(dm.length>=3?dm:tx),h(ac)].join(',')}catch(e){return null}})()"""

    // ⚠️ 1030 23:42 她点「写一句」整个卡死：网页的 alert/confirm/prompt 是同步的，页面 JS 停在那儿等回答，
    // 这时再 evaluateJavascript 去读颜色，回调永远排不上队 → 弹窗永远出不来 → 互相等死。
    // 所以网页弹窗只用缓存的颜色；缓存在页面加载完、回到前台时刷新（那时 JS 是空闲的）。
    @Volatile private var cachedPalette: IntArray? = null
    fun refreshPalette() = withPalette { if (it != null) cachedPalette = it }

    private fun withPalette(cb: (IntArray?) -> Unit) {
        try {
            webView.evaluateJavascript(PALETTE_JS) { raw ->
                val pal = try {
                    val str = org.json.JSONTokener(raw ?: "null").nextValue() as? String
                    str?.split(',')?.map { android.graphics.Color.parseColor(it) }?.toIntArray()?.takeIf { it.size == 4 }
                } catch (_: Exception) { null }
                cb(pal)
            }
        } catch (_: Exception) { cb(null) }
    }

    // 1030 她嫌系统白框丑：「这个提醒框要不要美化一下」。样子在 ThemedDialog 里。
    private fun showUpdateDialog(latest: Int, note: String, url: String) = withPalette { pal ->
        if (isFinishing || isDestroyed) return@withPalette
        val d = ThemedDialog(this, pal)
        d.show(
            icon = "🐦‍⬛", title = "归巢有新版本了", sub = "${BuildConfig.VERSION_NAME}  →  1.0.$latest",
            content = if (note.isNotEmpty()) d.noteBox(note) else null,
            foot = "下载后直接安装覆盖就行，不用卸载，聊天记录都在。",
            positive = "去下载", negative = "以后再说",
        ) { ok -> if (ok) startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
    }

    // 版本检查：服务端去问 GitHub Release 的构建号，本地拿 versionCode 比大小。
    // 有新版就弹一次，不强制；「以后再说」当次不再打扰。
    private fun checkUpdate() {
        Thread {
            try {
                val conn = java.net.URL("https://memory.ravenlove.cc/raven/app-latest")
                    .openConnection() as java.net.HttpURLConnection
                conn.connectTimeout = 8000
                conn.readTimeout = 8000
                val body = conn.inputStream.bufferedReader().use { it.readText() }
                conn.disconnect()
                val latest = Regex("\"versionCode\"\\s*:\\s*(\\d+)").find(body)
                    ?.groupValues?.get(1)?.toIntOrNull() ?: return@Thread
                val url = Regex("\"url\"\\s*:\\s*\"([^\"]+)\"").find(body)?.groupValues?.get(1) ?: return@Thread
                val note = Regex("\"note\"\\s*:\\s*\"([^\"]*)\"").find(body)?.groupValues?.get(1) ?: ""
                if (latest <= BuildConfig.VERSION_CODE) return@Thread
                runOnUiThread {
                    if (isFinishing || isDestroyed) return@runOnUiThread
                    showUpdateDialog(latest, note, url)
                }
            } catch (_: Exception) {
                // 查不到就算了，版本检查不该打断使用
            }
        }.start()
    }

    private fun requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(
                    this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), NOTIFICATION_PERM_CODE
                )
            }
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == CAMERA_PHOTO_PERM_CODE) {
            if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) openCamera()
            else {
                fileCallback?.onReceiveValue(null); fileCallback = null
                Toast.makeText(this, "需要相机权限才能直接拍照", Toast.LENGTH_LONG).show()
            }
            return
        }
        if (requestCode == AUDIO_PERM_CODE) {
            val request = pendingAudioPermission
            pendingAudioPermission = null
            if (grantResults.isNotEmpty() && grantResults.all { it == PackageManager.PERMISSION_GRANTED }) {
                request?.let { r -> r.grant(r.resources) }
            } else {
                request?.deny()
                val cam = permissions.contains(Manifest.permission.CAMERA)
                Toast.makeText(this, if (cam) "需要摄像头权限才能用手势" else "需要麦克风权限才能使用归巢通话", Toast.LENGTH_LONG).show()
            }
        }
    }

    // 拍照存进 cache/camera/，用 FileProvider 交给相机；拍完把这个地址交回页面
    @Suppress("DEPRECATION")
    private fun openCamera() {
        try {
            val dir = java.io.File(cacheDir, "camera").apply { mkdirs() }
            dir.listFiles()?.filter { System.currentTimeMillis() - it.lastModified() > 24 * 3600_000L }?.forEach { it.delete() }
            val file = java.io.File(dir, "photo-${System.currentTimeMillis()}.jpg")
            val uri = androidx.core.content.FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
            cameraPhotoUri = uri
            val intent = Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE)
                .putExtra(android.provider.MediaStore.EXTRA_OUTPUT, uri)
                .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            startActivityForResult(intent, CAMERA_PHOTO_CODE)
        } catch (e: Exception) {
            fileCallback?.onReceiveValue(null); fileCallback = null
            Toast.makeText(this, "相机没打开：${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == CAMERA_PHOTO_CODE) {
            val uri = cameraPhotoUri
            cameraPhotoUri = null
            fileCallback?.onReceiveValue(if (resultCode == RESULT_OK && uri != null) arrayOf(uri) else null)
            fileCallback = null
            return
        }
        if (requestCode == FILE_CHOOSER_CODE) {
            // 多选（贴图架的 <input multiple>）时系统把图放在 ClipData 里，parseResult 只读 data.data，会拿到 null（1015 她传贴图什么都没收到）
            val clip = data?.clipData
            fileCallback?.onReceiveValue(
                if (resultCode != RESULT_OK) null
                else if (clip != null && clip.itemCount > 0) Array(clip.itemCount) { clip.getItemAt(it).uri }
                else WebChromeClient.FileChooserParams.parseResult(resultCode, data)
            )
            fileCallback = null
        }
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (webView.canGoBack()) webView.goBack()
        else super.onBackPressed()
    }

    // 回到归巢就收起桌面小乌鸦，离开了再放出来
    override fun onStart() { super.onStart(); CrowOverlay.get(this).setForeground(true) }
    override fun onStop() { super.onStop(); CrowOverlay.get(this).setForeground(false) }

    // 桌面小乌鸦的设置（1015）：两个开关；开小乌鸦时没有悬浮窗权限就先去系统设置里给
    fun openCrowSettings() {
        val crow = CrowOverlay.get(this)
        withPalette { pal -> crowSettingsDialog(crow, pal) }
    }

    // 1101 她要的：加号里点「小乌鸦」直接二选一——留在桌面，还是先收起来（「加一个选择小乌鸦留桌面或者是暂时关掉的按钮」）。
    // 点外面、返回键＝什么都不改。原来的勾选框和「状态栏歌词胶囊」都拿掉了（她的原子岛从没显示过胶囊）
    private fun crowSettingsDialog(crow: CrowOverlay, pal: IntArray?) {
        mediaHelper.chipEnabled = false   // 恒为 false，顺手收掉旧包留下的胶囊通知
        val d = ThemedDialog(this, pal)
        val now = if (crow.enabled) "现在：离开归巢时，它蹲在屏幕边上陪你（放歌时带歌词）" else "现在：收起来了，桌面上没有它"
        d.show(title = "桌面小乌鸦", icon = "🐦‍⬛", body = now, foot = "长按小乌鸦换衣服，拖着能挪位置，点一下回归巢",
            positive = "留在桌面", negative = "先收起来",
            onNegative = { crow.enabled = false; Toast.makeText(this, "小乌鸦收起来了，想它了再来这儿叫", Toast.LENGTH_SHORT).show() },
            onDismiss = { ok ->
            if (!ok) return@show
            crow.enabled = true
            if (!crow.canDraw()) {
                Toast.makeText(this, "要先允许「显示在其他应用上层」", Toast.LENGTH_LONG).show()
                try { startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))) } catch (_: Exception) {}
            }
        })
    }

    override fun onDestroy() {
        CrowOverlay.get(this).release()
        mediaHelper.release()
        webView.destroy()
        super.onDestroy()
    }
}
