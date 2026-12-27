package app.orbit.tv

import java.net.InetAddress
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WebTest {
    @Test
    fun `solo pide a TMDB lo que usa la interfaz`() {
        for (path in
            listOf(
                "watch/providers/movie",
                "watch/providers/regions",
                "search/keyword",
                "discover/tv",
                "movie/550/external_ids",
                "tv/1399/watch/providers",
                "find/tt0137523",
                "search/movie",
                "movie/550",
            )) assertTrue(path, isTmdbPath(path))
        for (path in
            listOf(
                "account",
                "tv/550",
                "movie/..",
                "search/multi",
                "movie/../external_ids",
                "discover/movie?x=1",
                "movie//external_ids",
                "find/nm0000001",
                "movie/550\n",
            )) assertFalse(path, isTmdbPath(path))
    }

    @Test
    fun `solo lee entradas que tienen sentido`() {
        fun mark(start: Number, end: Number) = JSONObject().put("start_ms", start).put("end_ms", end)
        val intro = readIntro(mark(64_400, 107_200), 1320.0)!!
        assertEquals(64.4, intro.getDouble("start"), 0.0)
        assertEquals(107.2, intro.getDouble("end"), 0.0)
        for (wrong in
            listOf(
                null,
                mark(0, 0),
                mark(107_200, 64_400),
                mark(1000, 4000),
                mark(0, 900_000),
                mark(1_300_000, 1_340_000),
                JSONObject().put("start_ms", 5),
            )) assertNull("$wrong", readIntro(wrong, 1320.0))
    }

    @Test
    fun `reconoce las direcciones de la casa`() {
        for (address in
            listOf("192.168.1.1", "10.0.0.1", "127.0.0.1", "169.254.1.1", "100.64.0.1", "::1", "fd00::1", "::ffff:10.0.0.1")) {
            assertTrue(address, isHome(InetAddress.getByName(address)))
        }
        for (address in listOf("1.1.1.1", "100.128.0.1", "2606:4700::1111")) {
            assertFalse(address, isHome(InetAddress.getByName(address)))
        }
    }

    @Test
    fun `ofrece la version mas nueva de la tele y no la de escritorio`() {
        fun release(tag: String, vararg files: String) =
            JSONObject().put("tag_name", tag).put("body", JSONObject.NULL).put(
                "assets",
                JSONArray(
                    files.map {
                        JSONObject().put("name", it).put("size", 5).put("browser_download_url", "https://x/$tag")
                    }
                ),
            )
        val releases =
            JSONArray(
                listOf(
                    release("v0.14.0", "Orbit_0.14.0_amd64.deb"),
                    release("tv-v0.9.0", APK_NAME),
                    release("tv-v0.10.0", APK_NAME),
                    release("tv-v0.11.0"),
                    release("tv-vprueba", APK_NAME),
                )
            )
        val found = newestRelease(releases, "0.2.0")!!
        assertEquals("0.10.0", found.version)
        assertEquals("", found.notes)
        assertNull(newestRelease(releases, "0.10.0"))
    }
}
