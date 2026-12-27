package app.orbit.tv

import android.util.AtomicFile
import java.io.File
import java.io.FileNotFoundException

/** La biblioteca, los Add-ons y los ajustes. Qué contienen es cosa de la interfaz. */
class Files(private val folder: File) {
    fun read(name: String): String? =
        try {
            file(name).readFully().decodeToString()
        } catch (error: FileNotFoundException) {
            null
        }

    /** Si se va la luz a la mitad, queda lo que había antes. */
    @Synchronized
    fun write(name: String, text: String) {
        val file = file(name)
        val stream = file.startWrite()
        try {
            stream.write(text.encodeToByteArray())
            file.finishWrite(stream)
        } catch (error: Exception) {
            file.failWrite(stream)
            throw error
        }
    }

    private fun file(name: String): AtomicFile {
        require(name in NAMES) { "Orbit no guarda $name" }
        return AtomicFile(File(folder, name))
    }

    companion object {
        const val LIBRARY = "library.json"
        private val NAMES = setOf(LIBRARY, "settings.json", "addons.json")
    }
}
