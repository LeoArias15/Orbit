package app.orbit.tv

import java.io.IOException
import java.net.InetAddress
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import okhttp3.Dns
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request

/** Mismos nombres que `SourceCheck` en packages/addons/src/working.ts. */
enum class SourceKind(val text: String) {
    FILE("file"),
    HLS("hls"),
    DASH("dash"),

    /** No se comprobó o el servidor pidió esperar. Puede funcionar. */
    UNCHECKED("unchecked"),
    PAGE("page"),
    PROTECTED("protected"),
    DENIED("denied"),
    UNAVAILABLE("unavailable"),
}

/**
 * Abre el principio de un enlace para saber si es un video antes de ofrecerlo.
 * Hace lo mismo que source_check.rs, y tampoco intenta rodear nada: si el servidor
 * pide permiso o el video está protegido, la fuente se descarta.
 */
class SourceChecker(
    private val client: OkHttpClient,
    private val resolve: (String) -> List<InetAddress> = Dns.SYSTEM::lookup,
) {
    private val kinds = ConcurrentHashMap<String, SourceKind>()

    /** Lo que se averiguó de un enlace. ExoPlayer lo necesita si no acaba en .m3u8 o .mpd. */
    fun known(url: String): SourceKind? = kinds[url]

    /**
     * `addonUrl` es el Add-on que dio el enlace: su propio servidor sí puede estar en
     * la red de casa, porque la persona lo instaló.
     */
    suspend fun check(url: String, headers: Map<String, String>, addonUrl: String): SourceKind {
        val kind =
            try {
                io { open(url, headers, addonUrl.toHttpUrlOrNull()) }
            } catch (error: IOException) {
                SourceKind.UNAVAILABLE
            } catch (error: IllegalArgumentException) {
                // Una cabecera que no se puede mandar.
                SourceKind.UNAVAILABLE
            }
        kinds[url] = kind
        return kind
    }

    private fun open(text: String, headers: Map<String, String>, trusted: HttpUrl?): SourceKind {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(TIMEOUT_SECONDS)
        var url = text.toHttpUrlOrNull() ?: return SourceKind.UNAVAILABLE
        repeat(MAX_REDIRECTS + 1) {
            val addresses = resolve(url.host)
            if (!url.sameOrigin(trusted) && addresses.any(::isHome)) return SourceKind.UNCHECKED
            val left = deadline - System.nanoTime()
            if (left <= 0) return SourceKind.UNAVAILABLE
            // Se conecta a las direcciones recién revisadas, no a otras.
            val pinned =
                client.newBuilder()
                    .dns { addresses }
                    .followRedirects(false)
                    .callTimeout(left, TimeUnit.NANOSECONDS)
                    .build()
            val request = Request.Builder().url(url)
            headers.forEach { (name, value) -> request.header(name, value) }
            request.header("Range", "bytes=0-${HEAD_BYTES - 1}")
            pinned.newCall(request.build()).execute().use { response ->
                if (response.isRedirect) {
                    val next = response.header("Location")?.let(url::resolve)
                    url = next ?: return SourceKind.UNAVAILABLE
                    return@repeat
                }
                if (!response.isSuccessful) return refusal(response.code)
                val source = response.body.source()
                source.request(HEAD_BYTES)
                val head = source.buffer.readByteArray(minOf(HEAD_BYTES, source.buffer.size))
                return recognize(response.header("Content-Type").orEmpty().lowercase(), head)
            }
        }
        return SourceKind.UNAVAILABLE
    }

    private companion object {
        const val TIMEOUT_SECONDS = 8L
        const val MAX_REDIRECTS = 5

        /** Basta para reconocer un archivo o una lista, sin descargar el video. */
        const val HEAD_BYTES = 16L * 1024
    }
}

private fun refusal(status: Int): SourceKind =
    when (status) {
        401, 402, 403, 451 -> SourceKind.DENIED
        // El enlace existe, pero no aceptó esta petición corta.
        416, 429 -> SourceKind.UNCHECKED
        else -> SourceKind.UNAVAILABLE
    }

/** Manda el contenido: muchos servidores declaran mal el tipo. */
fun recognize(type: String, head: ByteArray): SourceKind {
    if (head.isEmpty()) return SourceKind.UNAVAILABLE
    val text = utf8Start(head).removePrefix("\uFEFF").trimStart()
    if (text.startsWith("#EXTM3U")) {
        val locked = "METHOD=SAMPLE-AES" in text || "com.widevine" in text
        return if (locked) SourceKind.PROTECTED else SourceKind.HLS
    }
    if (text.startsWith("<") && "<MPD" in text) {
        return if ("ContentProtection" in text) SourceKind.PROTECTED else SourceKind.DASH
    }
    val isText = text.isNotEmpty() && 0.toByte() !in head
    val isPage = type.startsWith("text/html") || type.startsWith("application/json")
    return if (isText || isPage) SourceKind.PAGE else SourceKind.FILE
}

/** Un video es binario y da un texto vacío. El final cortado de un texto no cuenta. */
private fun utf8Start(bytes: ByteArray): String {
    for (cut in 0..minOf(3, bytes.size - 1)) {
        try {
            val whole = ByteBuffer.wrap(bytes, 0, bytes.size - cut)
            return Charsets.UTF_8.newDecoder().decode(whole).toString()
        } catch (error: CharacterCodingException) {
            // Puede ser una letra partida al final.
        }
    }
    return ""
}
