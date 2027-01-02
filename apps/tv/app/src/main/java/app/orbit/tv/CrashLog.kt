package app.orbit.tv

import android.content.Context
import android.os.Build
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Guarda el último cierre inesperado para poder verlo en Ajustes y
 * diagnosticarlo en la tele de Fabián sin conectar nada.
 */
object CrashLog {
    private const val FILE = "ultimo-cierre.txt"
    private const val MAX_CHARS = 6000

    fun install(context: Context) {
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            runCatching { write(context, thread, error) }
            previous?.uncaughtException(thread, error)
        }
    }

    fun last(context: Context): String? {
        val file = File(context.filesDir, FILE)
        if (!file.exists()) return null
        return runCatching { file.readText().take(MAX_CHARS) }.getOrNull()
    }

    private fun write(context: Context, thread: Thread, error: Throwable) {
        val trace = StringWriter().also { error.printStackTrace(PrintWriter(it)) }.toString()
        val whenText =
            SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(Date())
        val text =
            buildString {
                appendLine("$whenText · Orbit TV ${BuildConfig.VERSION_NAME}")
                appendLine(
                    "${Build.MANUFACTURER} ${Build.MODEL} · Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})"
                )
                appendLine("Hilo: ${thread.name}")
                append(trace.take(MAX_CHARS))
            }
        File(context.filesDir, FILE).writeText(text)
    }
}
