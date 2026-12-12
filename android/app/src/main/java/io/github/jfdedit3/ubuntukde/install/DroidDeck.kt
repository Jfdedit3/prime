package io.github.jfdedit3.ubuntukde.install

import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.zip.GZIPInputStream

/** Système Ubuntu arm64 publié par DroidDeck. */
data class RuntimeManifest(
    val release: String,
    val name: String,
    val url: String,
    val sha256: String,
    val size: Long,
)

/** Pack du bureau KDE, décrit dans le système installé. */
data class DesktopPack(
    val tag: String,
    val url: String,
    val sha256: String,
    val size: Long,
)

/**
 * Lit les composants officiels de DroidDeck.
 *
 * Rien n'est embarqué dans l'APK : l'application télécharge le système et le
 * bureau publiés par DroidDeck, avec le SHA-256 fourni par leur catalogue.
 */
object DroidDeck {
    const val MANIFEST_URL =
        "https://raw.githubusercontent.com/Droid-Deck/DroidDeck-Components/main/linuxfs-ubuntu.json"

    const val DESKTOP_MANIFEST = "usr/share/droiddeck/desktop-pack.json"
    const val DESKTOP_FILES = "usr/share/droiddeck/desktop/files.tsv.gz"

    fun runtime(): RuntimeManifest {
        val json = JSONObject(Downloader.fetchText(MANIFEST_URL))
        val url = json.optString("url")
        val sha = json.optString("sha256")
        if (!url.startsWith("https://") || !isSha256(sha)) {
            throw IOException("Catalogue DroidDeck invalide.")
        }
        return RuntimeManifest(
            release = json.optString("release"),
            name = json.optString("name", "Linux runtime (Ubuntu)"),
            url = url,
            sha256 = sha,
            size = json.optLong("size", 0),
        )
    }

    fun desktopPack(rootfs: File): DesktopPack {
        val manifest = File(rootfs, DESKTOP_MANIFEST)
        if (!manifest.isFile) {
            throw IOException("Le pack du bureau est absent du système installé.")
        }
        val json = JSONObject(manifest.readText())
        val url = json.optString("url")
        val sha = json.optString("sha256")
        if (!url.startsWith("https://") || !isSha256(sha)) {
            throw IOException("Descripteur du bureau invalide.")
        }
        return DesktopPack(
            tag = json.optString("tag", "desktop"),
            url = url,
            sha256 = sha,
            size = json.optLong("size", 0),
        )
    }

    /**
     * Le pack du bureau dit quels fichiers du système il a retirés. Ils sont
     * encore présents après l'extraction, il faut les supprimer.
     */
    fun applyRemovals(rootfs: File) {
        val meta = File(rootfs, DESKTOP_FILES)
        if (!meta.isFile) {
            return
        }
        val root = rootfs.canonicalFile
        GZIPInputStream(meta.inputStream().buffered()).bufferedReader().useLines { lines ->
            lines.forEach { line ->
                val parts = line.split('\t')
                if (parts.size < 5 || parts[0] != "R") {
                    return@forEach
                }
                val relative = parts.last().removePrefix("./").trimStart('/')
                if (relative.isEmpty()) {
                    return@forEach
                }
                val target = File(root, relative)
                val path = target.canonicalPath
                if (path.startsWith(root.path + File.separator)) {
                    if (target.isFile) {
                        target.delete()
                    } else if (target.isDirectory) {
                        target.deleteRecursively()
                    }
                }
            }
        }
    }

    private fun isSha256(value: String): Boolean = value.matches(Regex("[0-9a-fA-F]{64}"))
}
