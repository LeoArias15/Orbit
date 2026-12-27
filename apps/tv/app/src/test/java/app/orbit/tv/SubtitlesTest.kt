package app.orbit.tv

import org.junit.Assert.assertEquals
import org.junit.Test

class SubtitlesTest {
    @Test
    fun `reconoce el formato por el contenido`() {
        assertEquals("text/vtt", subtitleType("WEBVTT\n\n00:01.000 --> 00:02.000\nHola"))
        assertEquals("text/x-ssa", subtitleType("[Script Info]\nTitle: x"))
        assertEquals("application/ttml+xml", subtitleType("<?xml version=\"1.0\"?><tt xmlns=\"x\"/>"))
        assertEquals("application/x-subrip", subtitleType("1\n00:00:01,000 --> 00:00:02,000\nHola"))
    }

    @Test
    fun `lee los acentos aunque el archivo sea viejo`() {
        assertEquals("¿Mañana?", decode("¿Mañana?".encodeToByteArray()))
        assertEquals("¿Mañana?", decode("\uFEFF¿Mañana?".encodeToByteArray()))
        assertEquals("¿Mañana?", decode("¿Mañana?".toByteArray(charset("windows-1252"))))
        assertEquals("¿Mañana?", decode("\uFEFF¿Mañana?".toByteArray(Charsets.UTF_16LE)))
    }
}
