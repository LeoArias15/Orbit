package app.orbit.tv

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.speech.RecognizerIntent
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.SubtitleView
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import org.json.JSONObject

/** La misma que `build.target` en apps/desktop/vite.config.ts. */
private const val MIN_WEBVIEW = 105
private const val ORIGIN = "https://${WebViewAssetLoader.DEFAULT_DOMAIN}"

/**
 * La ventana: el video abajo, los subtítulos encima y arriba la interfaz, que es una
 * página con el fondo transparente. Las teclas del control remoto llegan a la página.
 */
@OptIn(UnstableApi::class)
class MainActivity : ComponentActivity() {
    private val scope = MainScope()
    private var web: WebView? = null
    private var player: VideoPlayer? = null
    private var bridge: Bridge? = null
    private var p2p: P2pEngine? = null

    /** Quien espera lo que se está dictando. */
    private var heard: CompletableDeferred<String?>? = null
    private val voice =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val texts = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
            heard?.complete(texts?.firstOrNull())
        }

    fun canListen(): Boolean =
        Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).resolveActivity(packageManager) != null

    /** El micrófono lo maneja la tele: Orbit solo recibe el texto, sin pedir permiso. */
    suspend fun listen(language: String): String? {
        val answer = CompletableDeferred<String?>()
        heard?.complete(null)
        heard = answer
        val request =
            Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(
                    RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                    RecognizerIntent.LANGUAGE_MODEL_WEB_SEARCH,
                )
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
        try {
            voice.launch(request)
        } catch (error: ActivityNotFoundException) {
            throw OrbitError("Esta tele no puede escuchar.")
        }
        return answer.await()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        CrashLog.install(this)
        val version = WebViewCompat.getCurrentWebViewPackage(this)?.versionName
        val major = version?.substringBefore('.')?.toIntOrNull() ?: 0
        if (major < MIN_WEBVIEW || !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            askForWebView()
        } else {
            openOrbit()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun openOrbit() {
        val surface = SurfaceView(this)
        val frame = AspectRatioFrameLayout(this)
        frame.addView(surface, MATCH_PARENT, MATCH_PARENT)
        val subtitles = SubtitleView(this)
        val page = WebView(this)
        val root = FrameLayout(this)
        root.addView(frame, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT, Gravity.CENTER))
        root.addView(subtitles, MATCH_PARENT, MATCH_PARENT)
        root.addView(page, MATCH_PARENT, MATCH_PARENT)

        val services = Web()
        val sources = SourceChecker(services.http)
        val updates = Updates(this, services.http)
        val p2p = P2pEngine(this)
        val bridge = Bridge(this, scope, services, sources, Files(filesDir), updates, p2p)
        p2p.onStatus = { status -> runOnUiThread { bridge.emit("p2p-status", status) } }
        this.p2p = p2p
        val player =
            VideoPlayer(
                context = this,
                client = services.http,
                frame = frame,
                surface = surface,
                subtitles = subtitles,
                kindOf = sources::known,
                emit = { bridge.emit("player", it) },
                onPlaying = ::keepAwake,
            )
        bridge.player = player
        this.bridge = bridge
        this.player = player
        web = page

        page.setBackgroundColor(Color.TRANSPARENT)
        page.isVerticalScrollBarEnabled = false
        // El foco lo dibuja la página.
        if (android.os.Build.VERSION.SDK_INT >= 26) page.defaultFocusHighlightEnabled = false
        page.settings.apply {
            javaScriptEnabled = true
            // Respeta el ancho que pide la página y lo amplía a la pantalla.
            useWideViewPort = true
            loadWithOverviewMode = true
            // El tamaño de letra del sistema descuadraría las filas.
            textZoom = 100
            // Hay carteles que solo se sirven por http.
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            allowFileAccess = false
            allowContentAccess = false
        }
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        page.webViewClient = Client(WebViewAssetLoader.Builder()
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build())
        WebViewCompat.addWebMessageListener(page, "orbitNative", setOf(ORIGIN)) {
            _, message, _, isMainFrame, reply ->
            message.data?.takeIf { isMainFrame }?.let { bridge.receive(it, reply) }
        }
        onBackPressedDispatcher.addCallback(this) { press(KeyEvent.KEYCODE_ESCAPE) }
        setContentView(root)
        page.requestFocus()
        page.loadUrl("$ORIGIN/tv.html")
    }

    /** Solo carga la interfaz que viene dentro del APK. */
    private inner class Client(private val assets: WebViewAssetLoader) : WebViewClient() {
        override fun shouldInterceptRequest(
            view: WebView,
            request: WebResourceRequest,
        ): WebResourceResponse? = assets.shouldInterceptRequest(request.url)

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

        /** A una tele con poca memoria se le puede caer la página: se abre otra vez. */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            recreate()
            return true
        }
    }

    // Lint confunde este método de Activity con uno interno de AndroidX.
    @SuppressLint("RestrictedApi")
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val bridge = bridge ?: return super.dispatchKeyEvent(event)
        val pressed = event.action == KeyEvent.ACTION_DOWN
        if (event.keyCode == KeyEvent.KEYCODE_DPAD_CENTER && bridge.typing) {
            // Al soltar: si no, el teclado recién abierto recibe esta misma tecla.
            if (!pressed) bridge.emit("keyboard", JSONObject())
            return true
        }
        if (player?.active == true && event.keyCode in MEDIA_KEYS) {
            if (pressed) onMediaKey(event)
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    private fun onMediaKey(event: KeyEvent) {
        val order =
            when (event.keyCode) {
                // Se adelanta igual que con las flechas.
                KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> return press(KeyEvent.KEYCODE_DPAD_RIGHT)
                KeyEvent.KEYCODE_MEDIA_REWIND -> return press(KeyEvent.KEYCODE_DPAD_LEFT)
                KeyEvent.KEYCODE_MEDIA_PLAY -> "play"
                KeyEvent.KEYCODE_MEDIA_PAUSE -> "pause"
                KeyEvent.KEYCODE_MEDIA_STOP -> "stop"
                KeyEvent.KEYCODE_MEDIA_NEXT -> "next"
                else -> "toggle"
            }
        if (event.repeatCount == 0) bridge?.emit("media", JSONObject().put("type", order))
    }

    private fun press(key: Int) {
        web?.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, key))
        web?.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, key))
    }

    private fun keepAwake(playing: Boolean) {
        val flag = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
        if (playing) window.addFlags(flag) else window.clearFlags(flag)
    }

    override fun onStart() {
        super.onStart()
        web?.onResume()
    }

    override fun onStop() {
        super.onStop()
        // Al pausar, la interfaz guarda por dónde va el video.
        player?.setPaused(true)
        web?.onPause()
    }

    override fun onDestroy() {
        super.onDestroy()
        scope.cancel()
        player?.release()
        p2p?.release()
        web?.destroy()
    }

    /** Sin un WebView reciente la página no se puede dibujar: este aviso es de Android. */
    private fun askForWebView() {
        val text = TextView(this)
        text.setText(R.string.old_webview)
        text.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
        text.gravity = Gravity.CENTER
        val button = Button(this)
        button.setText(R.string.open_store)
        button.setOnClickListener {
            val store = Uri.parse("market://details?id=com.google.android.webview")
            try {
                startActivity(Intent(Intent.ACTION_VIEW, store))
            } catch (error: ActivityNotFoundException) {
                button.visibility = View.GONE
            }
        }
        val column = LinearLayout(this)
        column.orientation = LinearLayout.VERTICAL
        column.gravity = Gravity.CENTER
        val side = resources.displayMetrics.widthPixels / 6
        column.setPadding(side, 0, side, 0)
        column.addView(text, WRAP_CONTENT, WRAP_CONTENT)
        column.addView(button, WRAP_CONTENT, WRAP_CONTENT)
        setContentView(column)
        button.requestFocus()
    }

    private companion object {
        val MEDIA_KEYS =
            setOf(
                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
                KeyEvent.KEYCODE_MEDIA_PLAY,
                KeyEvent.KEYCODE_MEDIA_PAUSE,
                KeyEvent.KEYCODE_MEDIA_STOP,
                KeyEvent.KEYCODE_MEDIA_NEXT,
                KeyEvent.KEYCODE_MEDIA_FAST_FORWARD,
                KeyEvent.KEYCODE_MEDIA_REWIND,
            )
    }
}
