package app.orbit.tv

import java.net.InetAddress
import kotlinx.coroutines.runBlocking
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import okhttp3.OkHttpClient
import okio.Buffer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test

private val VIDEO = byteArrayOf(0, 0, 0, 0x20) + "ftypisom".encodeToByteArray() + byteArrayOf(0, 0, 2, 0)

class SourceCheckerTest {
    private val server = MockWebServer()

    @Before
    fun start() {
        server.dispatcher =
            object : Dispatcher() {
                override fun dispatch(request: RecordedRequest): MockResponse {
                    val video = MockResponse.Builder().code(206).body(Buffer().write(VIDEO)).build()
                    fun to(place: String) =
                        MockResponse.Builder().code(302).addHeader("Location", place).build()
                    return when (request.url.encodedPath) {
                        "/video" -> video
                        "/salto" -> to("/video")
                        "/bucle" -> to("/bucle")
                        "/archivo" -> to("file:///etc/passwd")
                        "/pagina" -> MockResponse(body = "<!doctype html><p>Hola")
                        "/clave" ->
                            if (request.headers["X-Clave"] == "1") video else MockResponse(code = 403)
                        else -> MockResponse(code = 404)
                    }
                }
            }
        server.start(InetAddress.getByName("127.0.0.1"), 0)
    }

    @After fun stop() = server.close()

    private fun check(path: String, headers: Map<String, String> = emptyMap(), addon: String? = null) =
        runBlocking {
            val base = server.url("/").toString()
            SourceChecker(OkHttpClient()).check(server.url(path).toString(), headers, addon ?: base)
        }

    @Test
    fun `distingue los videos de las paginas y los enlaces muertos`() {
        assertEquals(SourceKind.FILE, check("/video"))
        assertEquals(SourceKind.FILE, check("/salto"))
        assertEquals(SourceKind.UNAVAILABLE, check("/bucle"))
        assertEquals(SourceKind.UNAVAILABLE, check("/archivo"))
        assertEquals(SourceKind.PAGE, check("/pagina"))
        assertEquals(SourceKind.DENIED, check("/clave"))
        assertEquals(SourceKind.FILE, check("/clave", mapOf("X-Clave" to "1")))
        assertEquals(SourceKind.UNAVAILABLE, check("/no-existe"))
        assertEquals(SourceKind.UNAVAILABLE, check("/video", mapOf("mala\n" to "1")))
    }

    @Test
    fun `no toca la red de casa por un Add-on de fuera`() {
        val addon = "https://addon.example/manifest.json"
        assertEquals(SourceKind.UNCHECKED, check("/video", addon = addon))
        assertEquals(0, server.requestCount)
    }

    @Test
    fun `reconoce las listas y la proteccion`() {
        fun kind(type: String, body: String) = recognize(type, body.encodeToByteArray())
        assertEquals(SourceKind.HLS, kind("text/plain", "#EXTM3U\n#EXT-X-VERSION:3"))
        assertEquals(SourceKind.HLS, kind("", "\uFEFF#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"k\""))
        assertEquals(SourceKind.PROTECTED, kind("", "#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES"))
        assertEquals(SourceKind.DASH, kind("", "<?xml version=\"1.0\"?>\n<MPD>"))
        assertEquals(SourceKind.PROTECTED, kind("", "<MPD><ContentProtection/>"))
        assertEquals(SourceKind.PAGE, kind("video/mp4", "<html>"))
        assertEquals(SourceKind.PAGE, kind("application/json", "{}"))
        assertEquals(SourceKind.UNAVAILABLE, kind("video/mp4", ""))
        assertEquals(SourceKind.FILE, recognize("text/plain", VIDEO))
        // Un texto cortado a media letra sigue siendo texto.
        assertEquals(SourceKind.PAGE, recognize("", "página con ñ".encodeToByteArray().dropLast(1).toByteArray()))
    }
}
