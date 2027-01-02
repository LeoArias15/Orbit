package app.orbit.tv

import android.content.Context
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.SurfaceView
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.VideoSize
import androidx.media3.common.text.CueGroup
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.Renderer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.text.TextOutput
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.SubtitleView
import java.io.IOException
import java.util.ArrayList
import java.util.concurrent.TimeUnit
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject

private const val TAG = "Orbit"

/** Cada cuánto se avisa del avance de la reproducción. */
private const val POSITION_INTERVAL = 250L

/** Cada cuánto se mira si toca otro subtítulo de un archivo suelto. */
private const val SUBTITLE_INTERVAL = 100L
private const val MAX_SUBTITLE_BYTES = 8L * 1024 * 1024

/** Separación entre los subtítulos y el borde de abajo, como parte de la altura. */
private const val BOTTOM = 0.06f

/**
 * El reproductor de la tele. Hacia la interfaz se porta igual que el de escritorio
 * (crates/orbit-player): recibe las mismas órdenes y cuenta el mismo estado.
 */
@OptIn(UnstableApi::class)
class VideoPlayer(
    private val context: Context,
    client: OkHttpClient,
    private val frame: AspectRatioFrameLayout,
    surface: SurfaceView,
    private val subtitles: SubtitleView,
    private val kindOf: (String) -> SourceKind?,
    private val emit: (JSONObject) -> Unit,
    private val onPlaying: (Boolean) -> Unit,
) : Player.Listener {
    private class Track(val group: Tracks.Group, val index: Int) {
        val format: Format = group.getTrackFormat(index)
    }

    private class External(val title: String, val language: String, val file: SubtitleFile)

    /** Un video puede durar horas: aquí solo cuenta lo que se queda sin responder. */
    private val http =
        client.newBuilder().callTimeout(0, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS).build()
    private val source = OkHttpDataSource.Factory(http)
    private val main = Handler(Looper.getMainLooper())

    private var status = "idle"
    private var subtitleLanguages = emptyList<String?>()
    /** Falta decidir si este video necesita subtítulos. */
    private var undecided = false
    private var tracks = emptyList<Track>()
    /** Es música o radio: hay sonido y ninguna imagen. */
    private var soundOnly = false
    private val external = mutableListOf<External>()
    private var shown: External? = null
    @Volatile private var delayUs = 0L

    private val player: ExoPlayer =
        ExoPlayer.Builder(context, Renderers())
            .setMediaSourceFactory(DefaultMediaSourceFactory(source))
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(C.USAGE_MEDIA)
                    .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
                    .build(),
                true,
            )
            .setHandleAudioBecomingNoisy(true)
            .build()

    init {
        player.setVideoSurfaceView(surface)
        player.addListener(this)
        subtitles.setApplyEmbeddedFontSizes(false)
        setSubtitleScale(1.0)
        setSubtitlePosition(100)
    }

    /** Prueba primero con lo que trae la tele y, si no puede, con FFmpeg. */
    private inner class Renderers : DefaultRenderersFactory(context) {
        init {
            setExtensionRendererMode(EXTENSION_RENDERER_MODE_ON)
            setEnableDecoderFallback(true)
        }

        override fun buildTextRenderers(
            context: Context,
            output: TextOutput,
            outputLooper: Looper,
            extensionRendererMode: Int,
            out: ArrayList<Renderer>,
        ) {
            val own = ArrayList<Renderer>()
            super.buildTextRenderers(context, output, outputLooper, extensionRendererMode, own)
            own.mapTo(out) { DelayedRenderer(it, ::delayUs) }
        }
    }

    fun load(
        url: String,
        headers: Map<String, String>,
        start: Double,
        languages: List<String>,
        subtitleLanguages: List<String>,
    ) {
        // Solo direcciones de la web: ningún Add-on puede abrir archivos de la tele.
        url.toHttpUrlOrNull() ?: throw OrbitError("La dirección del video no es válida.")
        source.setDefaultRequestProperties(headers)
        this.subtitleLanguages = subtitleLanguages.ifEmpty { languages }.map(::sameLanguage)
        undecided = true
        tracks = emptyList()
        soundOnly = false
        external.clear()
        show(null)
        player.trackSelectionParameters =
            player.trackSelectionParameters
                .buildUpon()
                .clearOverrides()
                .setPreferredAudioLanguages(*languages.toTypedArray())
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                .build()
        val type =
            when (kindOf(url)) {
                SourceKind.HLS -> MimeTypes.APPLICATION_M3U8
                SourceKind.DASH -> MimeTypes.APPLICATION_MPD
                else -> null
            }
        val item = MediaItem.Builder().setUri(url).setMimeType(type).build()
        player.setMediaItem(item, (start * 1000).toLong().coerceAtLeast(0))
        player.playWhenReady = true
        status = "loading"
        player.prepare()
        tell()
    }

    fun stop() {
        status = "idle"
        player.stop()
        player.clearMediaItems()
        show(null)
        tell()
    }

    fun release() {
        main.removeCallbacksAndMessages(null)
        player.release()
    }

    fun setPaused(paused: Boolean) {
        player.playWhenReady = !paused
    }

    val active: Boolean get() = status != "idle"

    fun seek(seconds: Double) = player.seekTo((seconds * 1000).toLong().coerceAtLeast(0))

    fun setMuted(muted: Boolean) {
        player.volume = if (muted) 0f else 1f
    }

    /** Los números de pista son su lugar en la lista; los archivos sueltos van después. */
    fun setTrack(id: Int) {
        external.getOrNull(id - FIRST_EXTERNAL)?.let {
            hideEmbedded()
            show(it)
            return tell()
        }
        val track = tracks.getOrNull(id - 1) ?: return
        val isText = track.group.type == C.TRACK_TYPE_TEXT
        if (isText) show(null)
        player.trackSelectionParameters =
            player.trackSelectionParameters
                .buildUpon()
                .setTrackTypeDisabled(track.group.type, false)
                .setOverrideForType(TrackSelectionOverride(track.group.mediaTrackGroup, track.index))
                .build()
        tell()
    }

    fun hideSubtitles() {
        hideEmbedded()
        show(null)
        tell()
    }

    /** Descarga un subtítulo y lo activa. */
    suspend fun addSubtitle(url: String, title: String, language: String) {
        val item = player.currentMediaItem
        val file =
            try {
                io {
                    http.newBuilder()
                        .callTimeout(30, TimeUnit.SECONDS)
                        .build()
                        .newCall(Request.Builder().url(url).build())
                        .execute()
                        .use {
                            if (!it.isSuccessful) throw IOException("respondió ${it.code}")
                            val body = it.body.source()
                            if (body.request(MAX_SUBTITLE_BYTES + 1)) throw IOException("muy grande")
                            SubtitleFile(body.readByteArray())
                        }
                }
            } catch (error: java.util.concurrent.CancellationException) {
                throw error
            } catch (error: Exception) {
                Log.w(TAG, "subtítulo: ${error.message}")
                throw OrbitError("No se pudo cargar el subtítulo.")
            }
        // Mientras se descargaba se pudo pasar a otro video.
        if (player.currentMediaItem !== item) return
        external.add(External(title, language, file))
        setTrack(FIRST_EXTERNAL + external.lastIndex)
    }

    fun setSubtitleDelay(seconds: Double) {
        delayUs = (seconds * 1_000_000).toLong()
    }

    fun setSubtitleScale(scale: Double) {
        val size = SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * scale.toFloat().coerceIn(0.5f, 3f)
        subtitles.setFractionalTextSize(size)
    }

    /** Altura de los subtítulos, donde 100 es el borde de abajo. */
    fun setSubtitlePosition(percent: Int) {
        subtitles.setBottomPaddingFraction(BOTTOM + (100 - percent.coerceIn(0, 100)) / 100f)
    }

    fun setSubtitleStyle(color: String, outline: Double, background: Double) {
        val letters = if (Regex("#[0-9A-Fa-f]{6}").matches(color)) Color.parseColor(color) else Color.WHITE
        val box = Color.argb((background.coerceIn(0.0, 1.0) * 255).toInt(), 0, 0, 0)
        val edge =
            if (outline > 0) CaptionStyleCompat.EDGE_TYPE_OUTLINE else CaptionStyleCompat.EDGE_TYPE_NONE
        subtitles.setStyle(
            CaptionStyleCompat(letters, box, Color.TRANSPARENT, edge, Color.BLACK, null)
        )
    }

    // Lo que cuenta ExoPlayer

    override fun onPlaybackStateChanged(state: Int) {
        if (status == "idle") return
        if (state == Player.STATE_READY) status = "ready"
        if (state == Player.STATE_ENDED) {
            status = "idle"
            tell()
            emit(JSONObject().put("type", "ended"))
        } else tell()
    }

    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) = tell()

    override fun onIsPlayingChanged(isPlaying: Boolean) {
        onPlaying(isPlaying)
        main.removeCallbacks(followPosition)
        if (isPlaying) main.post(followPosition)
    }

    private val followPosition =
        object : Runnable {
            override fun run() {
                tell()
                main.postDelayed(this, POSITION_INTERVAL)
            }
        }

    override fun onVideoSizeChanged(size: VideoSize) {
        if (size.height > 0) {
            frame.setAspectRatio(size.width * size.pixelWidthHeightRatio / size.height)
        }
    }

    override fun onCues(group: CueGroup) {
        if (shown == null) subtitles.setCues(group.cues)
    }

    override fun onTracksChanged(all: Tracks) {
        tracks =
            all.groups
                .filter { it.type in KINDS }
                .flatMap { group -> (0 until group.length).map { Track(group, it) } }
                .filter { it.group.isTrackSupported(it.index) }
        if (all.groups.isEmpty()) return
        soundOnly = all.groups.none { it.type == C.TRACK_TYPE_VIDEO }
        // Sin esto, ExoPlayer pondría solo el sonido de un video que la tele no entiende.
        if (all.containsType(C.TRACK_TYPE_VIDEO) && !all.isTypeSupported(C.TRACK_TYPE_VIDEO)) {
            return fail(WRONG_FORMAT)
        }
        if (undecided) {
            undecided = false
            chooseSubtitle()
        }
        tell()
    }

    /** Los del propio video, si el audio no está en ese idioma. */
    private fun chooseSubtitle() {
        val audio = tracks.find { it.group.type == C.TRACK_TYPE_AUDIO && it.isSelected }
        if (sameLanguage(audio?.format?.language) in subtitleLanguages) return
        val found =
            tracks.indexOfFirst {
                it.group.type == C.TRACK_TYPE_TEXT && sameLanguage(it.format.language) in subtitleLanguages
            }
        if (found >= 0) setTrack(found + 1)
    }

    override fun onPlayerError(error: PlaybackException) {
        Log.w(TAG, "video: ${error.errorCodeName}", error)
        if (error.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) {
            player.seekToDefaultPosition()
            player.prepare()
            return
        }
        // Los códigos van por grupos: 3000 es el archivo y 4000, decodificarlo.
        fail(if (error.errorCode in 3000..4999) WRONG_FORMAT else "No se pudo cargar el video.")
    }

    private fun fail(message: String) {
        if (status == "idle") return
        stop()
        emit(JSONObject().put("type", "failed").put("message", message))
    }

    // Subtítulos sueltos

    private fun hideEmbedded() {
        player.trackSelectionParameters =
            player.trackSelectionParameters
                .buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                .build()
    }

    private fun show(subtitle: External?) {
        shown = subtitle
        subtitles.setCues(null)
        main.removeCallbacks(followSubtitle)
        if (subtitle != null) main.post(followSubtitle)
    }

    private val followSubtitle =
        object : Runnable {
            override fun run() {
                val file = shown?.file ?: return
                subtitles.setCues(file.at(player.currentPosition * 1000 - delayUs))
                main.postDelayed(this, SUBTITLE_INTERVAL)
            }
        }

    // El estado, con los nombres de crates/orbit-player/src/state.rs

    private val Track.isSelected: Boolean get() = group.isTrackSelected(index)

    private fun tell() {
        val duration = player.duration
        val known = duration != C.TIME_UNSET && !player.isCurrentMediaItemLive
        val state =
            JSONObject()
                .put("status", status)
                .put("position", player.currentPosition / 1000.0)
                .put("duration", if (known) duration / 1000.0 else JSONObject.NULL)
                .put("paused", !player.playWhenReady)
                .put("buffering", player.playbackState == Player.STATE_BUFFERING)
                .put("volume", 100)
                .put("soundOnly", soundOnly)
                .put("muted", player.volume == 0f)
                .put("tracks", trackList())
        emit(JSONObject().put("type", "state").put("state", state))
    }

    private fun trackList(): JSONArray {
        val list = JSONArray()
        tracks.forEachIndexed { index, track ->
            list.put(
                JSONObject()
                    .put("id", index + 1)
                    .put("kind", KINDS[track.group.type])
                    .put("title", track.format.label ?: JSONObject.NULL)
                    .put("language", track.format.language ?: JSONObject.NULL)
                    .put("codec", track.format.sampleMimeType?.substringAfter('/') ?: JSONObject.NULL)
                    .put("external", false)
                    .put("selected", track.isSelected)
            )
        }
        external.forEachIndexed { index, subtitle ->
            list.put(
                JSONObject()
                    .put("id", FIRST_EXTERNAL + index)
                    .put("kind", "subtitle")
                    .put("title", subtitle.title)
                    .put("language", subtitle.language)
                    .put("codec", JSONObject.NULL)
                    .put("external", true)
                    .put("selected", subtitle === shown)
            )
        }
        return list
    }

    private companion object {
        const val FIRST_EXTERNAL = 1000
        const val WRONG_FORMAT = "La tele no pudo abrir este formato de video."
        val KINDS =
            mapOf(
                C.TRACK_TYPE_VIDEO to "video",
                C.TRACK_TYPE_AUDIO to "audio",
                C.TRACK_TYPE_TEXT to "subtitle",
            )

        /** «spa», «es» y «es-MX» son el mismo idioma. */
        fun sameLanguage(code: String?): String? =
            code?.let { Util.normalizeLanguageCode(it)?.substringBefore('-') }
    }
}
