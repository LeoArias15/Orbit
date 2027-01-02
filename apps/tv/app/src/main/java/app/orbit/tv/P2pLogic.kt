package app.orbit.tv

import java.net.URLEncoder

/** Piezas del motor P2P que se pueden probar sin la librería nativa. */
object P2pLogic {
    data class TorrentFile(
        val index: Int,
        val name: String,
        val path: String,
        val size: Long,
        val offset: Long,
    )

    private val videoExtensions =
        setOf("mp4", "m4v", "mkv", "webm", "mov", "avi", "ts", "m2ts", "mpg", "mpeg", "wmv", "flv")

    private val trackerSchemes = listOf("udp://", "http://", "https://", "ws://", "wss://")

    /** Trackers del Add-on más unos públicos, sin repetidos ni direcciones raras. */
    fun cleanTrackers(values: List<String>): List<String> {
        val defaults =
            listOf(
                "udp://tracker.opentrackr.org:1337/announce",
                "udp://open.stealth.si:80/announce",
                "udp://tracker.torrent.eu.org:451/announce",
            )
        return (values + defaults)
            .map { it.trim().removePrefix("tracker:") }
            .filter { tracker ->
                tracker.length <= 2048 && trackerSchemes.any { tracker.startsWith(it) }
            }
            .distinct()
            .take(32)
    }

    fun magnet(infoHash: String, trackers: List<String>): String {
        val query =
            cleanTrackers(trackers).joinToString("") { tracker ->
                "&tr=" + URLEncoder.encode(tracker, "UTF-8")
            }
        return "magnet:?xt=urn:btih:$infoHash$query"
    }

    fun isVideo(name: String): Boolean =
        name.substringAfterLast('.', "").lowercase() in videoExtensions

    /**
     * Qué archivo es el video: el que dice el Add-on, el que se llama como
     * dice, o el video más grande. Como en el escritorio (ruta A).
     */
    fun pickFile(files: List<TorrentFile>, fileIdx: Int?, filename: String?): TorrentFile? {
        val videos = files.filter { isVideo(it.name) }
        if (videos.isEmpty()) return null
        if (fileIdx != null) videos.firstOrNull { it.index == fileIdx }?.let { return it }
        val wanted = filename?.substringAfterLast('/')?.substringAfterLast('\\')
        if (!wanted.isNullOrBlank()) {
            videos.firstOrNull { it.name.equals(wanted, ignoreCase = true) }?.let { return it }
        }
        return videos.maxByOrNull { it.size }
    }

    /** Rango HTTP «bytes=a-b» sobre un archivo de [size] bytes. */
    fun range(header: String?, size: Long): LongRange? {
        if (size <= 0) return null
        if (header.isNullOrBlank()) return 0 until size
        val match = Regex("""bytes=(\d*)-(\d*)""").matchEntire(header.trim()) ?: return null
        val (from, to) = match.destructured
        if (from.isEmpty() && to.isEmpty()) return null
        return if (from.isEmpty()) {
            val suffix = to.toLongOrNull() ?: return null
            if (suffix <= 0) null else maxOf(0, size - suffix) until size
        } else {
            val start = from.toLongOrNull() ?: return null
            if (start >= size) return null
            val end = if (to.isEmpty()) size - 1 else minOf(to.toLongOrNull() ?: return null, size - 1)
            if (end < start) null else start..end
        }
    }

    fun contentType(name: String): String =
        when (name.substringAfterLast('.', "").lowercase()) {
            "mp4", "m4v" -> "video/mp4"
            "webm" -> "video/webm"
            "mkv" -> "video/x-matroska"
            "mov" -> "video/quicktime"
            "avi" -> "video/x-msvideo"
            "ts", "m2ts" -> "video/mp2t"
            else -> "application/octet-stream"
        }
}
