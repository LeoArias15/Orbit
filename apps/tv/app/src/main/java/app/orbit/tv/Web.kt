package app.orbit.tv

import java.io.IOException
import java.net.InetAddress
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runInterruptible
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONException
import org.json.JSONObject
import org.json.JSONTokener

const val USER_AGENT = "Orbit/${BuildConfig.VERSION_NAME}"

/** Un error que la persona puede leer. La interfaz lo traduce. */
class OrbitError(message: String) : Exception(message)

private const val MAX_ADDON_BYTES = 16L * 1024 * 1024

/** Lo que Orbit pide a internet, aparte del video. Igual que addon_http.rs, tmdb.rs e intro.rs. */
class Web(
    private val client: OkHttpClient =
        OkHttpClient.Builder()
            .callTimeout(20, TimeUnit.SECONDS)
            .addNetworkInterceptor { chain ->
                chain.proceed(chain.request().newBuilder().header("User-Agent", USER_AGENT).build())
            }
            .build(),
    private val tmdbKey: String = BuildConfig.TMDB_API_KEY,
) {
    val http: OkHttpClient get() = client

    /** El JSON que da un Add-on, tal cual. */
    suspend fun addonJson(url: String): Any {
        val address = url.toHttpUrlOrNull() ?: throw OrbitError("La dirección del Add-on no es válida.")
        val body =
            io {
                val response =
                    try {
                        client.newCall(Request(address)).execute()
                    } catch (error: java.io.InterruptedIOException) {
                        throw OrbitError("El Add-on tardó demasiado en responder.")
                    } catch (error: IOException) {
                        throw OrbitError("No se pudo conectar con el Add-on.")
                    }
                response.use {
                    if (!it.isSuccessful) {
                        throw OrbitError("El Add-on respondió con un error (${it.code}).")
                    }
                    try {
                        // `request` devuelve si hay al menos tantos bytes.
                        if (it.body.source().request(MAX_ADDON_BYTES + 1)) {
                            throw OrbitError("La respuesta del Add-on es demasiado grande.")
                        }
                        it.body.string()
                    } catch (error: IOException) {
                        throw OrbitError("Se cortó la conexión con el Add-on.")
                    }
                }
            }
        return parseJson(body) ?: throw OrbitError("Ese enlace no devuelve los datos de un Add-on.")
    }

    val tmdbReady: Boolean get() = tmdbKey.isNotEmpty()

    suspend fun tmdb(path: String, params: Map<String, String>): Any {
        if (!tmdbReady) throw OrbitError("Esta versión de Orbit no trae la clave de TMDB.")
        if (!isTmdbPath(path)) throw OrbitError("Orbit no pide eso a TMDB.")
        val url = "https://api.themoviedb.org/3/$path".toHttpUrl().newBuilder()
        params.forEach { (name, value) -> url.addQueryParameter(name, value) }
        // TMDB da dos: una clave corta, que va en la dirección, y un token largo.
        val request =
            if (tmdbKey.startsWith("ey")) {
                Request.Builder().url(url.build()).header("Authorization", "Bearer $tmdbKey").build()
            } else {
                Request(url.addQueryParameter("api_key", tmdbKey).build())
            }
        val (status, body) =
            io {
                try {
                    client.newCall(request).execute().use { it.code to it.body.string() }
                } catch (error: IOException) {
                    throw OrbitError("No se pudo conectar con TMDB.")
                }
            }
        return when (status) {
            200 -> parseJson(body) ?: throw OrbitError("La respuesta de TMDB no se entiende.")
            401 -> throw OrbitError("TMDB no acepta la clave de esta versión de Orbit.")
            429 -> throw OrbitError("TMDB pide esperar un momento. Inténtalo de nuevo.")
            else -> throw OrbitError("TMDB respondió con un error ($status).")
        }
    }

    /**
     * Dónde está la entrada de un episodio, según IntroDB y SkipDB (licencia ODbL).
     * `null` si nadie la ha marcado o no hay conexión: el video se ve igual.
     */
    suspend fun intro(imdb: String, season: Int, episode: Int, duration: Double): JSONObject? {
        if (!Regex("tt\\d+").matches(imdb)) return null
        val query = mapOf("imdb_id" to imdb, "season" to "$season", "episode" to "$episode")
        val first = ask("https://api.introdb.app/segments", query)
        readIntro(first?.optJSONObject("intro"), duration)?.let { return it }
        // SkipDB ajusta los tiempos a la duración de esta copia.
        val length = mapOf("duration" to "${Math.round(duration)}")
        val second = ask("https://api.skipdb.tv/api/segments", query + length)
        return readIntro(second?.optJSONObject("segments")?.optJSONObject("intro"), duration)
    }

    private suspend fun ask(api: String, query: Map<String, String>): JSONObject? {
        val url = api.toHttpUrl().newBuilder()
        query.forEach { (name, value) -> url.addQueryParameter(name, value) }
        return try {
            io {
                client.newCall(Request(url.build())).execute().use {
                    if (it.isSuccessful) parseJson(it.body.string()) as? JSONObject else null
                }
            }
        } catch (error: IOException) {
            null
        }
    }
}

/** Corre algo que espera a la red. Si nadie espera ya la respuesta, se interrumpe. */
suspend fun <T> io(block: () -> T): T = runInterruptible(Dispatchers.IO, block)

/** Un objeto o una lista; `null` si el texto es otra cosa. */
fun parseJson(text: String): Any? =
    try {
        JSONTokener(text).nextValue().takeIf { it is JSONObject || it is org.json.JSONArray }
    } catch (error: JSONException) {
        null
    }

/** Solo lo que usa `packages/platforms`. */
fun isTmdbPath(path: String): Boolean = TMDB_PATHS.any { it.matches(path) }

private val TMDB_PATHS =
    listOf(
        "watch/providers/(regions|movie|tv)",
        "discover/(movie|tv)",
        "search/(keyword|movie)",
        "(movie|tv)/\\d+/(external_ids|watch/providers)",
        "movie/\\d+",
        "find/tt\\d+",
    ).map(::Regex)

/** En lo que dura menos no da tiempo a pulsar el botón; más que lo otro es un error. */
private val INTRO_SECONDS = 8.0..300.0

fun readIntro(mark: JSONObject?, duration: Double): JSONObject? {
    val start = (mark?.optDouble("start_ms") ?: return null) / 1000
    val end = mark.optDouble("end_ms") / 1000
    // Si falta alguno es NaN, y ninguna comparación con NaN se cumple.
    if (!(start >= 0 && end < duration && end - start in INTRO_SECONDS)) return null
    return JSONObject().put("start", start).put("end", end)
}

/** Direcciones de la casa: un Add-on no debe poder usar Orbit para tocar sus aparatos. */
fun isHome(address: InetAddress): Boolean {
    val bytes = address.address.map { it.toInt() and 0xff }
    return address.isLoopbackAddress ||
        address.isAnyLocalAddress ||
        address.isLinkLocalAddress ||
        address.isSiteLocalAddress ||
        // Redes compartidas por el proveedor y redes privadas como Tailscale.
        (bytes.size == 4 && bytes[0] == 100 && bytes[1] in 64..127) ||
        (bytes.size == 4 && bytes.all { it == 255 }) ||
        (bytes.size == 16 && bytes[0] and 0xfe == 0xfc)
}

fun HttpUrl.sameOrigin(other: HttpUrl?): Boolean =
    other != null && scheme == other.scheme && host == other.host && port == other.port
