package app.orbit.tv

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CompletableDeferred
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject

private const val RELEASES = "https://api.github.com/repos/LeoArias15/Orbit/releases?per_page=50"

/**
 * Las versiones de la tele se publican con etiquetas propias (tv-v0.1.0): la «latest»
 * de GitHub es siempre la de escritorio, que es la que mira la app de Linux.
 */
private const val TAG_PREFIX = "tv-v"
const val APK_NAME = "Orbit-TV.apk"

data class Release(val version: String, val notes: String, val url: String, val bytes: Long)

/** La más nueva para la tele, si es posterior a `current` y trae su APK. */
fun newestRelease(releases: JSONArray, current: String): Release? =
    (0 until releases.length())
        .map(releases::getJSONObject)
        .mapNotNull(::readRelease)
        .maxWithOrNull(compareBy(versionOrder) { it.version })
        ?.takeIf { versionOrder.compare(it.version, current) > 0 }

private fun readRelease(release: JSONObject): Release? {
    val version = release.getString("tag_name").removePrefix(TAG_PREFIX)
    if (!release.getString("tag_name").startsWith(TAG_PREFIX)) return null
    if (!Regex("\\d+\\.\\d+\\.\\d+").matches(version)) return null
    val assets = release.getJSONArray("assets")
    val apk =
        (0 until assets.length()).map(assets::getJSONObject).find { it.getString("name") == APK_NAME }
            ?: return null
    // Las notas vacías llegan como null.
    val notes = if (release.isNull("body")) "" else release.getString("body")
    return Release(version, notes, apk.getString("browser_download_url"), apk.getLong("size"))
}

private val versionOrder: Comparator<String> =
    compareBy({ it.part(0) }, { it.part(1) }, { it.part(2) })

private fun String.part(index: Int): Int = split(".")[index].toIntOrNull() ?: 0

/**
 * Busca versiones nuevas y las instala. Android solo reemplaza Orbit por un APK firmado
 * con la misma llave, y siempre le pregunta a la persona.
 */
class Updates(private val context: Context, private val client: OkHttpClient) {
    private var found: Release? = null

    suspend fun check(): Any {
        val (status, body) =
            io {
                try {
                    client.newCall(Request.Builder().url(RELEASES).build()).execute().use {
                        it.code to it.body.string()
                    }
                } catch (error: IOException) {
                    throw OrbitError("No se pudo conectar con GitHub.")
                }
            }
        if (status != 200) throw OrbitError("GitHub respondió con un error ($status).")
        val releases =
            parseJson(body) as? JSONArray ?: throw OrbitError("La respuesta de GitHub no se entiende.")
        val release = newestRelease(releases, BuildConfig.VERSION_NAME)
        found = release
        return release?.let {
            JSONObject().put("version", it.version).put("notes", it.notes).put("bytes", it.bytes)
        } ?: JSONObject.NULL
    }

    suspend fun install(progress: (JSONObject) -> Unit) {
        val release = found ?: throw OrbitError("No hay ninguna actualización pendiente.")
        if (Build.VERSION.SDK_INT >= 26 && !context.packageManager.canRequestPackageInstalls()) {
            openPermission()
            throw OrbitError(
                "Permite a Orbit instalar apps en los ajustes de tu tele e inténtalo de nuevo."
            )
        }
        val file = File(context.cacheDir, APK_NAME)
        try {
            io {
                download(release, file) { percent ->
                    progress(JSONObject().put("step", "downloading").put("percent", percent))
                }
            }
            val name = context.packageManager.getPackageArchiveInfo(file.path, 0)?.packageName
            if (name != context.packageName) throw OrbitError("Tu tele no instaló la actualización.")
            progress(JSONObject().put("step", "installing"))
            handOver(file)
        } finally {
            file.delete()
        }
    }

    private fun openPermission() {
        val page =
            Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${context.packageName}"),
            )
        try {
            context.startActivity(page.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (error: android.content.ActivityNotFoundException) {
            Log.w("Orbit", "esta tele no tiene esa página de ajustes")
        }
    }

    private fun download(release: Release, file: File, onPercent: (Long) -> Unit) {
        val patient = client.newBuilder().callTimeout(30, TimeUnit.MINUTES).build()
        try {
            patient.newCall(Request.Builder().url(release.url).build()).execute().use { response ->
                if (!response.isSuccessful) throw IOException("respondió ${response.code}")
                val source = response.body.byteStream()
                file.outputStream().use { out ->
                    val buffer = ByteArray(64 * 1024)
                    var done = 0L
                    var last = -1L
                    while (true) {
                        val size = source.read(buffer)
                        if (size < 0) break
                        out.write(buffer, 0, size)
                        done += size
                        val percent = (done * 100 / release.bytes.coerceAtLeast(1)).coerceAtMost(100)
                        if (percent != last) onPercent(percent)
                        last = percent
                    }
                    if (done != release.bytes) throw IOException("llegó incompleta")
                }
            }
        } catch (error: IOException) {
            Log.w("Orbit", "actualización: ${error.message}")
            throw OrbitError("Se cortó la descarga de la actualización. Inténtalo de nuevo.")
        }
    }

    /** Si todo sale bien, Android cierra esta versión para poner la nueva. */
    private suspend fun handOver(file: File) {
        val installer = context.packageManager.packageInstaller
        val mode = PackageInstaller.SessionParams.MODE_FULL_INSTALL
        val id = installer.createSession(PackageInstaller.SessionParams(mode))
        val result = CompletableDeferred<Int>()
        InstallReceiver.result = result
        io {
            installer.openSession(id).use { session ->
                session.openWrite(APK_NAME, 0, file.length()).use { out ->
                    file.inputStream().use { it.copyTo(out) }
                    session.fsync(out)
                }
                // Android rellena el aviso con el resultado: tiene que poder cambiarse.
                val mutable = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
                val answer =
                    PendingIntent.getBroadcast(
                        context,
                        id,
                        Intent(context, InstallReceiver::class.java),
                        PendingIntent.FLAG_UPDATE_CURRENT or mutable,
                    )
                session.commit(answer.intentSender)
            }
        }
        when (result.await()) {
            PackageInstaller.STATUS_SUCCESS -> {}
            PackageInstaller.STATUS_FAILURE_ABORTED -> throw OrbitError("La instalación se canceló.")
            else -> throw OrbitError("Tu tele no instaló la actualización.")
        }
    }
}

/** Recibe de Android cómo va la instalación. */
class InstallReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val failed = PackageInstaller.STATUS_FAILURE
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, failed)
        if (status != PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Log.i("Orbit", "instalación: ${intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}")
            result?.complete(status)
            return
        }
        @Suppress("DEPRECATION") val question = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
        if (question == null) result?.complete(failed)
        else context.startActivity(question.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    companion object {
        var result: CompletableDeferred<Int>? = null
    }
}
