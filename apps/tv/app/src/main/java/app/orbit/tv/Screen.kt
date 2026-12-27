package app.orbit.tv

import android.content.Context
import android.hardware.display.DisplayManager
import android.media.MediaCodecInfo
import android.media.MediaCodecInfo.CodecProfileLevel
import android.media.MediaCodecList
import android.os.Build
import android.view.Display
import org.json.JSONArray
import org.json.JSONObject

/** Qué puede mostrar y decodificar esta tele. Mismos nombres que `Device` en choose.ts. */
fun deviceInfo(context: Context): JSONObject {
    val manager = context.getSystemService(DisplayManager::class.java)
    val display = manager.getDisplay(Display.DEFAULT_DISPLAY)
    // Muchas teles 4K dibujan los menús a 1080p y solo el video a su tamaño real.
    val mode = display.supportedModes.maxBy { it.physicalWidth.toLong() * it.physicalHeight }
    val screen = JSONObject().put("width", mode.physicalWidth).put("height", mode.physicalHeight)
    return JSONObject()
        .put("screen", screen)
        .put("threads", Runtime.getRuntime().availableProcessors())
        .put("decoders", decoders)
}

private val decoders: JSONArray by lazy {
    val codecs =
        MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.filter {
            !it.isEncoder && it.isHardware
        }
    val found = JSONArray()
    for ((codec, type) in TYPES) {
        for (tenBit in listOf(false, true)) {
            val height =
                codecs
                    .filter { type in it.supportedTypes }
                    .map { it.getCapabilitiesForType(type) }
                    .filter { !tenBit || it.isTenBit(type) }
                    .maxOfOrNull { it.videoCapabilities?.supportedHeights?.upper ?: 0 }
            if (height == null || height == 0) continue
            found.put(
                JSONObject().put("codec", codec).put("tenBit", tenBit).put("maxHeight", height)
            )
        }
    }
    found
}

private val TYPES =
    mapOf(
        "h264" to "video/avc",
        "hevc" to "video/hevc",
        "vp9" to "video/x-vnd.on2.vp9",
        "av1" to "video/av01",
    )

private val TEN_BIT =
    mapOf(
        "video/hevc" to CodecProfileLevel.HEVCProfileMain10,
        "video/x-vnd.on2.vp9" to CodecProfileLevel.VP9Profile2,
        "video/av01" to CodecProfileLevel.AV1ProfileMain10,
    )

private fun MediaCodecInfo.CodecCapabilities.isTenBit(type: String): Boolean {
    val wanted = TEN_BIT[type] ?: return false
    return profileLevels.any { it.profile == wanted }
}

private val MediaCodecInfo.isHardware: Boolean
    get() =
        if (Build.VERSION.SDK_INT >= 29) {
            isHardwareAccelerated
        } else {
            !name.startsWith("OMX.google.", true) && !name.startsWith("c2.android.", true)
        }
