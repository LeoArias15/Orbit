package app.orbit.tv

import android.content.Context
import android.os.StatFs
import android.util.Log
import com.frostwire.jlibtorrent.Priority
import com.frostwire.jlibtorrent.SessionHandle
import com.frostwire.jlibtorrent.SessionManager
import com.frostwire.jlibtorrent.SessionParams
import com.frostwire.jlibtorrent.TorrentFlags
import com.frostwire.jlibtorrent.TorrentHandle
import com.frostwire.jlibtorrent.TorrentInfo
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.io.RandomAccessFile
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.SecureRandom
import java.util.concurrent.Executors
import java.util.concurrent.ThreadFactory
import kotlin.concurrent.thread
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/**
 * El motor P2P de la tele: el equivalente de crates/orbit-p2p en el
 * escritorio, con libtorrent (jlibtorrent). Con P2P activado —viene
 * activado de fábrica en la tele— reproduce el torrent que trae un
 * Add-on esté o no en el catálogo comprobado (ruta A): se lee la lista
 * de archivos, se descarga solo el video elegido en orden y se sirve
 * al reproductor por una dirección local secreta con rangos HTTP.
 * Al cerrar se borra lo descargado.
 */
class P2pEngine(context: Context) {
    data class Settings(val enabled: Boolean, val uploadKilobytes: Int, val diskMegabytes: Int)

    private val prefs = context.getSharedPreferences("orbit-p2p", Context.MODE_PRIVATE)
    private val folder = File(context.cacheDir, "p2p").apply { mkdirs() }

    @Volatile private var session: SessionManager? = null
    @Volatile private var handle: TorrentHandle? = null
    @Volatile private var server: ServerSocket? = null
    @Volatile private var chosen: P2pLogic.TorrentFile? = null
    @Volatile private var pieceLength: Int = 0
    @Volatile private var token: String = ""
    @Volatile private var statusThread: Thread? = null
    private val clients =
        Executors.newCachedThreadPool(
            ThreadFactory { task ->
                Thread(task, "orbit-p2p-cliente").apply {
                    isDaemon = true
                    setUncaughtExceptionHandler { _, error ->
                        Log.w("Orbit", "cliente P2P", error)
                    }
                }
            }
        )

    /** Avisa a la interfaz de cómo va la carga. Lo pone el Bridge. */
    var onStatus: ((JSONObject) -> Unit)? = null

    fun settings(): Settings =
        Settings(
            enabled = prefs.getBoolean("enabled", true),
            uploadKilobytes = prefs.getInt("uploadKilobytes", 200),
            diskMegabytes = prefs.getInt("diskMegabytes", 5000),
        )

    fun overview(): JSONObject {
        val current = settings()
        val settings =
            JSONObject()
                .put("enabled", current.enabled)
                .put("uploadKilobytes", current.uploadKilobytes)
                .put("diskMegabytes", current.diskMegabytes)
        return JSONObject().put("settings", settings).put("works", JSONArray())
    }

    fun configure(settings: Settings) {
        prefs
            .edit()
            .putBoolean("enabled", settings.enabled)
            .putInt("uploadKilobytes", settings.uploadKilobytes)
            .putInt("diskMegabytes", settings.diskMegabytes)
            .apply()
        session?.uploadRateLimit(settings.uploadKilobytes * 1024)
        if (!settings.enabled) close()
    }

    private fun session(): SessionManager =
        session
            ?: synchronized(this) {
                session
                    ?: SessionManager().also {
                        val params = SessionParams()
                        params.setPosixDiskIO()
                        params.settings.apply {
                            connectionsLimit(60)
                            activeDownloads(1)
                            activeSeeds(0)
                            maxPeerlistSize(200)
                            maxQueuedDiskBytes(2 * 1024 * 1024)
                        }
                        it.start(params)
                        it.uploadRateLimit(settings().uploadKilobytes * 1024)
                        session = it
                    }
            }

    /**
     * Abre el torrent de un Add-on y devuelve la dirección local del
     * video. Tarda lo que tarde en encontrar peers y el principio del
     * archivo; mientras, avisa del estado cada segundo.
     */
    suspend fun open(
        infoHash: String,
        fileIdx: Int?,
        filename: String?,
        trackers: List<String>,
    ): String =
        withContext(Dispatchers.IO) {
            val hash = infoHash.lowercase()
            if (!Regex("[0-9a-f]{40}").matches(hash)) {
                throw OrbitError("Ese torrent no tiene un hash válido.")
            }
            if (!settings().enabled) {
                throw OrbitError("P2P está apagado en Ajustes.")
            }
            close()
            val started = System.currentTimeMillis()
            emitStatus("metadata", null, 0, 0, started)
            val magnet = P2pLogic.magnet(hash, trackers)
            val metadata =
                fetchMetadata(magnet, started)
                    ?: throw OrbitError(
                        "Nadie está compartiendo esta fuente ahora mismo: " +
                            "no se pudo leer la lista de archivos del torrent en 120 segundos."
                    )
            val info = TorrentInfo(metadata)
            val storage = info.files()
            val files =
                (0 until storage.numFiles()).map { index ->
                    P2pLogic.TorrentFile(
                        index = index,
                        name = storage.fileName(index),
                        path = storage.filePath(index),
                        size = storage.fileSize(index),
                        offset = storage.fileOffset(index),
                    )
                }
            val file =
                P2pLogic.pickFile(files, fileIdx, filename)
                    ?: throw OrbitError("Este torrent no trae ningún video que Orbit pueda reproducir.")
            val limit = settings().diskMegabytes.toLong() * 1024 * 1024
            if (file.size > limit) {
                throw OrbitError(
                    "Este video ocupa más que el límite de disco de P2P. " +
                        "Sube el límite en Ajustes si tu tele tiene espacio."
                )
            }
            if (StatFs(folder.path).availableBytes < file.size) {
                throw OrbitError("No hay espacio libre en la tele para este video.")
            }
            val priorities =
                Array(files.size) { index ->
                    if (index == file.index) Priority.NORMAL else Priority.IGNORE
                }
            val current = session()
            current.download(
                info,
                folder,
                null,
                priorities,
                null,
                TorrentFlags.SEQUENTIAL_DOWNLOAD,
            )
            val torrent = waitHandle(current, hash)
            handle = torrent
            chosen = file
            pieceLength = storage.pieceLength()
            torrent.resume()
            waitEdges(torrent, file, started)
            val url = serve(file)
            startStatusLoop(torrent, file, started)
            emitStatus("ready", torrent, file, started)
            url
        }

    /** fetchMagnet bloquea; mientras tanto se cuenta el tiempo en la interfaz. */
    private fun fetchMetadata(magnet: String, started: Long): ByteArray? {
        var result: ByteArray? = null
        var failure: Exception? = null
        val worker =
            thread(name = "orbit-p2p-metadata") {
                try {
                    result = session().fetchMagnet(magnet, 120, folder)
                } catch (error: Exception) {
                    failure = error
                }
            }
        while (worker.isAlive) {
            emitStatus("metadata", null, 0, 0, started)
            worker.join(1000)
        }
        failure?.let { Log.e("Orbit", "fetchMagnet", it) }
        return result
    }

    private fun waitHandle(session: SessionManager, hash: String): TorrentHandle {
        val deadline = System.currentTimeMillis() + 60_000
        while (System.currentTimeMillis() < deadline) {
            session.torrentHandles
                .firstOrNull { it.infoHash().toString().contains(hash, ignoreCase = true) }
                ?.let {
                    return it
                }
            Thread.sleep(250)
        }
        throw OrbitError("Nadie está compartiendo esta fuente ahora mismo.")
    }

    /** El principio y el final del archivo, como en el escritorio. */
    private fun waitEdges(torrent: TorrentHandle, file: P2pLogic.TorrentFile, started: Long) {
        val first = (file.offset / pieceLength).toInt()
        val last = ((file.offset + file.size - 1) / pieceLength).toInt()
        runCatching { torrent.setPieceDeadline(first, 0) }
        if (last != first) runCatching { torrent.setPieceDeadline(last, 0) }
        val deadline = System.currentTimeMillis() + 60_000
        while (System.currentTimeMillis() < deadline) {
            emitStatus("downloading", torrent, file, started)
            if (have(torrent, first) && have(torrent, last)) return
            Thread.sleep(500)
        }
        val peers = runCatching { torrent.status().numPeers() }.getOrDefault(0)
        throw OrbitError(
            if (peers == 0) {
                "Nadie está compartiendo esta fuente ahora mismo: " +
                    "no se encontró ningún peer en 60 segundos."
            } else {
                "Esta fuente va demasiado lenta: hay $peers peers " +
                    "pero el video no llegó a arrancar en 60 segundos."
            }
        )
    }

    private fun serve(file: P2pLogic.TorrentFile): String {
        token =
            ByteArray(18)
                .also { SecureRandom().nextBytes(it) }
                .joinToString("") { "%02x".format(it) }
        val socket = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
        server = socket
        thread(name = "orbit-p2p-http", isDaemon = true) {
            while (!socket.isClosed) {
                try {
                    val client = socket.accept()
                    clients.execute { answer(client, file) }
                } catch (_: Exception) {
                    break
                }
            }
        }
        val extension = file.name.substringAfterLast('.', "mp4")
        return "http://127.0.0.1:${socket.localPort}/$token/video.$extension"
    }

    private fun answer(client: Socket, file: P2pLogic.TorrentFile) {
        try {
            answerOrThrow(client, file)
        } catch (error: Exception) {
            // ExoPlayer cierra conexiones al buscar o salir: eso no es un cierre de la app.
            Log.w("Orbit", "sirviendo torrent: ${error.message}")
            runCatching { client.close() }
        }
    }

    private fun answerOrThrow(client: Socket, file: P2pLogic.TorrentFile) {
        client.soTimeout = 30_000
        client.use { socket ->
            val reader = BufferedReader(InputStreamReader(socket.getInputStream()))
            val request = reader.readLine() ?: return
            val parts = request.split(" ")
            if (parts.size < 2 || !parts[1].startsWith("/$token/")) {
                return reply(socket, 404, "No encontrado")
            }
            var rangeHeader: String? = null
            while (true) {
                val line = reader.readLine() ?: break
                if (line.isEmpty()) break
                if (line.startsWith("Range:", ignoreCase = true)) {
                    rangeHeader = line.substringAfter(':').trim()
                }
            }
            val range =
                P2pLogic.range(rangeHeader, file.size)
                    ?: return reply(socket, 416, "Rango no válido")
            val partial = rangeHeader != null
            val head =
                buildString {
                    append(if (partial) "HTTP/1.1 206 Partial Content\r\n" else "HTTP/1.1 200 OK\r\n")
                    append("Content-Type: ${P2pLogic.contentType(file.name)}\r\n")
                    append("Accept-Ranges: bytes\r\n")
                    append("Content-Length: ${range.last - range.first + 1}\r\n")
                    if (partial) {
                        append("Content-Range: bytes ${range.first}-${range.last}/${file.size}\r\n")
                    }
                    append("Connection: close\r\n\r\n")
                }
            val output = socket.getOutputStream()
            output.write(head.toByteArray())
            if (parts[0] == "HEAD") return
            val onDisk = File(folder, file.path)
            RandomAccessFile(onDisk, "r").use { disk ->
                var position = range.first
                val buffer = ByteArray(64 * 1024)
                while (position <= range.last) {
                    if (!waitPiece(file, position)) return
                    disk.seek(position)
                    val wanted = minOf(buffer.size.toLong(), range.last - position + 1).toInt()
                    val read = disk.read(buffer, 0, wanted)
                    if (read <= 0) {
                        Thread.sleep(100)
                        continue
                    }
                    output.write(buffer, 0, read)
                    output.flush()
                    position += read
                }
            }
        }
    }

    private fun reply(socket: Socket, code: Int, text: String) {
        val body = text.toByteArray()
        socket.getOutputStream().write(
            ("HTTP/1.1 $code\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n")
                .toByteArray() + body
        )
    }

    /** Espera a que la pieza de esa posición esté descargada, pidiéndola ya. */
    private fun waitPiece(file: P2pLogic.TorrentFile, position: Long): Boolean {
        val torrent = handle ?: return false
        val piece = ((file.offset + position) / pieceLength).toInt()
        if (have(torrent, piece)) return true
        runCatching { torrent.setPieceDeadline(piece, 0) }
        val next = piece + 1
        if ((next.toLong() * pieceLength) < file.offset + file.size) {
            runCatching { torrent.setPieceDeadline(next, 1000) }
        }
        val deadline = System.currentTimeMillis() + 120_000
        while (System.currentTimeMillis() < deadline) {
            if (handle == null) return false
            if (have(torrent, piece)) return true
            Thread.sleep(100)
        }
        return false
    }

    private fun startStatusLoop(torrent: TorrentHandle, file: P2pLogic.TorrentFile, started: Long) {
        statusThread?.interrupt()
        statusThread =
            thread(name = "orbit-p2p-status", isDaemon = true) {
                while (handle === torrent && !Thread.currentThread().isInterrupted) {
                    runCatching { emitStatus("downloading", torrent, file, started) }
                    try {
                        Thread.sleep(1000)
                    } catch (_: InterruptedException) {
                        break
                    }
                }
            }
    }

    private fun emitStatus(
        phase: String,
        torrent: TorrentHandle?,
        file: P2pLogic.TorrentFile?,
        started: Long,
    ) {
        val status = runCatching { torrent?.status() }.getOrNull()
        val downloaded =
            if (torrent != null && file != null) {
                runCatching { torrent.fileProgress()[file.index] }.getOrDefault(0)
            } else {
                0
            }
        onStatus?.invoke(
            JSONObject()
                .put("phase", phase)
                .put("peers", status?.numPeers() ?: JSONObject.NULL)
                .put("downloadMbps", (status?.downloadRate() ?: 0) / 1_000_000.0)
                .put("downloadedBytes", downloaded)
                .put("totalBytes", file?.size ?: 0)
                .put("elapsedSeconds", (System.currentTimeMillis() - started) / 1000)
        )
    }

    private fun emitStatus(
        phase: String,
        torrent: TorrentHandle?,
        downloaded: Long,
        total: Long,
        started: Long,
    ) {
        onStatus?.invoke(
            JSONObject()
                .put("phase", phase)
                .put("peers", JSONObject.NULL)
                .put("downloadMbps", 0.0)
                .put("downloadedBytes", downloaded)
                .put("totalBytes", total)
                .put("elapsedSeconds", (System.currentTimeMillis() - started) / 1000)
        )
    }

    private fun have(torrent: TorrentHandle, piece: Int): Boolean =
        runCatching { torrent.havePiece(piece) }.getOrDefault(false)

    /** Cierra la fuente y borra lo descargado, como en el escritorio. */
    fun close() {
        statusThread?.interrupt()
        statusThread = null
        runCatching { server?.close() }
        server = null
        val torrent = handle
        handle = null
        chosen = null
        if (torrent != null) {
            runCatching { session?.remove(torrent, SessionHandle.DELETE_FILES) }
        }
    }

    fun release() {
        close()
        val current = session
        session = null
        if (current != null) {
            thread(name = "orbit-p2p-stop") { runCatching { current.stop() } }
        }
    }
}
