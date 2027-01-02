package app.orbit.tv

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.util.Log
import androidx.webkit.JavaScriptReplyProxy
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * Atiende las órdenes de la interfaz. Son las mismas que en la app de escritorio
 * registra src-tauri/src/main.rs, y los mensajes, los de src/tv/native.ts.
 */
class Bridge(
    private val activity: MainActivity,
    private val scope: CoroutineScope,
    private val web: Web,
    private val sources: SourceChecker,
    private val files: Files,
    private val updates: Updates,
    private val p2p: P2pEngine,
) {
    lateinit var player: VideoPlayer
    private var page: JavaScriptReplyProxy? = null

    /** Lo que está enfocado es un campo de texto. */
    var typing = false
        private set

    fun receive(text: String, from: JavaScriptReplyProxy) {
        page = from
        val message = JSONObject(text)
        val id = message.getInt("id")
        val command = message.getString("command")
        scope.launch {
            val answer = JSONObject().put("id", id)
            try {
                answer.put("value", run(command, message.getJSONObject("args")))
            } catch (error: CancellationException) {
                throw error
            } catch (error: OrbitError) {
                answer.put("error", error.message)
            } catch (error: Exception) {
                Log.e("Orbit", command, error)
                answer.put("error", error.message ?: "Error desconocido")
            }
            from.postMessage(answer.toString())
        }
    }

    fun emit(event: String, payload: JSONObject) {
        page?.postMessage(JSONObject().put("event", event).put("payload", payload).toString())
    }

    private suspend fun run(command: String, args: JSONObject): Any =
        when (command) {
            "app_version" -> BuildConfig.VERSION_NAME
            "last_crash" -> CrashLog.last(activity) ?: JSONObject.NULL
            "exit_app" -> done { activity.finish() }
            "set_typing" -> done { typing = args.getBoolean("typing") }
            "can_listen" -> activity.canListen()
            "listen" -> activity.listen(args.getString("language")) ?: JSONObject.NULL
            "read_store" -> read(args.getString("file"))
            "write_store" -> write(args.getString("file"), args.getString("json"))
            "read_library" -> read(Files.LIBRARY)
            "write_library" -> write(Files.LIBRARY, args.getString("json"))
            "fetch_addon_json" -> web.addonJson(args.getString("url"))
            "check_source" ->
                sources
                    .check(args.getString("url"), args.texts("headers"), args.getString("addonUrl"))
                    .text
            "tmdb_ready" -> web.tmdbReady
            "tmdb_get" -> web.tmdb(args.getString("path"), args.texts("params"))
            "find_intro" ->
                web.intro(
                    args.getString("imdb"),
                    args.getInt("season"),
                    args.getInt("episode"),
                    args.getDouble("duration"),
                ) ?: JSONObject.NULL
            "device_info" -> io { deviceInfo(activity) }
            "open_link" -> open(args.getString("url"))
            "update_check" -> updates.check()
            "update_install" -> install(args.getInt("onProgress"))
            // Los avisos con Orbit cerrado son de la app de escritorio.
            "p2p_overview" -> p2p.overview()
            "p2p_configure" -> done { p2p.configure(p2pSettings(args.getJSONObject("settings"))) }
            "p2p_open" ->
                p2p.open(
                    args.getString("infoHash"),
                    if (args.isNull("fileIdx")) null else args.getInt("fileIdx"),
                    if (args.isNull("filename")) null else args.getString("filename"),
                    args.list("trackers"),
                )
            "p2p_close" -> done { p2p.close() }
            "save_followed",
            "media_show" -> JSONObject.NULL
            "player_load" ->
                done {
                    player.load(
                        args.getString("url"),
                        args.texts("headers"),
                        args.getDouble("start"),
                        args.list("languages"),
                        args.list("subtitleLanguages"),
                    )
                }
            "player_configure" -> done { configure(args.getJSONObject("options")) }
            "player_stop" -> done { player.stop() }
            "player_set_paused" -> done { player.setPaused(args.getBoolean("paused")) }
            "player_seek" -> done { player.seek(args.getDouble("seconds")) }
            // El volumen es el de la tele.
            "player_set_volume" -> JSONObject.NULL
            "player_set_muted" -> done { player.setMuted(args.getBoolean("muted")) }
            "player_set_audio" -> done { player.setTrack(args.getInt("id")) }
            "player_set_subtitle" ->
                done { if (args.isNull("id")) player.hideSubtitles() else player.setTrack(args.getInt("id")) }
            "player_add_subtitle" ->
                done {
                    player.addSubtitle(
                        args.getString("url"),
                        args.getString("title"),
                        args.getString("language"),
                    )
                }
            "player_set_subtitle_delay" -> done { player.setSubtitleDelay(args.getDouble("seconds")) }
            "player_set_subtitle_scale" -> done { player.setSubtitleScale(args.getDouble("scale")) }
            "player_set_subtitle_position" -> done { player.setSubtitlePosition(args.getInt("percent")) }
            else -> throw IllegalArgumentException("orden desconocida: $command")
        }

    private inline fun done(action: () -> Unit): Any {
        action()
        return JSONObject.NULL
    }

    private suspend fun read(file: String): Any = io { files.read(file) } ?: JSONObject.NULL

    private suspend fun write(file: String, text: String): Any {
        io { files.write(file, text) }
        return JSONObject.NULL
    }

    private fun configure(options: JSONObject) =
        player.setSubtitleStyle(
            options.getString("subtitleColor"),
            options.getDouble("subtitleOutline"),
            options.getDouble("subtitleBackground"),
        )

    /** Las direcciones vienen de los Add-ons: solo se abren páginas seguras. */
    private fun open(url: String): Any {
        val page = Uri.parse(url)
        if (page.scheme != "https" || page.host.isNullOrEmpty()) {
            throw OrbitError("Orbit solo abre páginas web seguras.")
        }
        try {
            activity.startActivity(Intent(Intent.ACTION_VIEW, page))
        } catch (error: ActivityNotFoundException) {
            throw OrbitError("Esta tele no tiene con qué abrir esa página.")
        }
        return JSONObject.NULL
    }

    private suspend fun install(channel: Int): Any {
        updates.install { step ->
            val message = JSONObject().put("channel", channel).put("payload", step).toString()
            activity.runOnUiThread { page?.postMessage(message) }
        }
        return JSONObject.NULL
    }

    private fun p2pSettings(settings: JSONObject) =
        P2pEngine.Settings(
            enabled = settings.getBoolean("enabled"),
            uploadKilobytes = settings.getInt("uploadKilobytes"),
            diskMegabytes = settings.getInt("diskMegabytes"),
        )
}

private fun JSONObject.texts(name: String): Map<String, String> {
    val values = getJSONObject(name)
    return values.keys().asSequence().associateWith(values::getString)
}

private fun JSONObject.list(name: String): List<String> {
    val values = getJSONArray(name)
    return List(values.length(), values::getString)
}
