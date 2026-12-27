package app.orbit.tv

import androidx.annotation.OptIn
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.text.Cue
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ForwardingRenderer
import androidx.media3.exoplayer.Renderer
import androidx.media3.extractor.text.CuesWithTiming
import androidx.media3.extractor.text.DefaultSubtitleParserFactory
import androidx.media3.extractor.text.SubtitleParser
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.Charset

/**
 * Subtítulos de un archivo suelto, como los de los Add-ons. ExoPlayer solo los admite
 * al abrir el video, así que Orbit los lee y los muestra por su cuenta.
 */
@OptIn(UnstableApi::class)
class SubtitleFile(bytes: ByteArray) {
    private val lines = mutableListOf<CuesWithTiming>()

    init {
        val text = decode(bytes)
        val format = Format.Builder().setSampleMimeType(subtitleType(text)).build()
        DefaultSubtitleParserFactory()
            .create(format)
            .parse(text.encodeToByteArray(), SubtitleParser.OutputOptions.allCues(), lines::add)
        require(lines.any { it.cues.isNotEmpty() }) { "no trae subtítulos" }
    }

    fun at(microseconds: Long): List<Cue> =
        lines
            .filter { microseconds >= it.startTimeUs && microseconds < it.endTimeUs }
            .flatMap { it.cues }
}

/** El formato se reconoce por el contenido: los enlaces casi nunca lo dicen. */
fun subtitleType(text: String): String {
    val start = text.trimStart()
    return when {
        start.startsWith("WEBVTT") -> MimeTypes.TEXT_VTT
        start.startsWith("[Script Info]", ignoreCase = true) -> MimeTypes.TEXT_SSA
        start.startsWith("<") && "<tt" in start -> MimeTypes.APPLICATION_TTML
        else -> MimeTypes.APPLICATION_SUBRIP
    }
}

/** Muchos subtítulos viejos en español no están en UTF-8. */
fun decode(bytes: ByteArray): String {
    val marks =
        listOf(
            byteArrayOf(0xff.toByte(), 0xfe.toByte()) to Charsets.UTF_16LE,
            byteArrayOf(0xfe.toByte(), 0xff.toByte()) to Charsets.UTF_16BE,
        )
    for ((mark, charset) in marks) {
        if (bytes.take(2) == mark.toList()) return String(bytes, 2, bytes.size - 2, charset)
    }
    val text =
        try {
            Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString()
        } catch (error: CharacterCodingException) {
            String(bytes, Charset.forName("windows-1252"))
        }
    return text.removePrefix("\uFEFF")
}

/** Dibuja los subtítulos del propio video antes o después de su momento. */
@OptIn(UnstableApi::class)
class DelayedRenderer(renderer: Renderer, private val delay: () -> Long) :
    ForwardingRenderer(renderer) {
    override fun render(positionUs: Long, elapsedRealtimeUs: Long) =
        super.render(positionUs - delay(), elapsedRealtimeUs)
}
