package app.orbit.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class P2pLogicTest {
    private fun file(index: Int, name: String, size: Long) =
        P2pLogic.TorrentFile(index, name, "carpeta/$name", size, 0)

    @Test
    fun eligeElArchivoQueDiceElAddon() {
        val files =
            listOf(
                file(0, "muestra.mp4", 10),
                file(1, "pelicula.mkv", 100),
                file(2, "subtitulos.srt", 1),
            )
        assertEquals(0, P2pLogic.pickFile(files, 0, null)?.index)
        assertEquals(1, P2pLogic.pickFile(files, null, "pelicula.mkv")?.index)
        assertEquals(1, P2pLogic.pickFile(files, null, null)?.index)
        assertNull(P2pLogic.pickFile(listOf(file(0, "notas.txt", 1)), null, null))
    }

    @Test
    fun magnetConTrackersLimpios() {
        val magnet =
            P2pLogic.magnet(
                "a".repeat(40),
                listOf("tracker:udp://tracker.example:1337/announce", "magnet:mal", "udp://tracker.example:1337/announce"),
            )
        assertTrue(magnet.startsWith("magnet:?xt=urn:btih:" + "a".repeat(40)))
        assertEquals(1, magnet.split("tracker.example").size - 1)
        assertTrue(!magnet.contains("magnet%3Amal"))
    }

    @Test
    fun rangosHttp() {
        assertEquals(0L..99L, P2pLogic.range(null, 100))
        assertEquals(10L..19L, P2pLogic.range("bytes=10-19", 100))
        assertEquals(90L..99L, P2pLogic.range("bytes=90-", 100))
        assertEquals(90L..99L, P2pLogic.range("bytes=-10", 100))
        assertNull(P2pLogic.range("bytes=100-", 100))
        assertNull(P2pLogic.range("bytes=50-40", 100))
    }
}
