package io.github.jfdedit3.ubuntukde.install

import android.os.StatFs
import java.io.File
import java.util.Locale

/**
 * Installe le système Ubuntu arm64 et le bureau KDE publiés par DroidDeck
 * dans les fichiers privés de l'application.
 */
class RuntimeInstaller(
    private val context: android.content.Context,
    private val log: (String) -> Unit,
    private val stage: (String) -> Unit,
    private val progress: (Long, Long) -> Unit,
) {
    val rootfs: File = File(context.filesDir, "linuxfs")
    private val cache: File = File(context.cacheDir, "droiddeck")
    private val marker: File = File(rootfs, ".ubuntukde/installed")

    fun installed(): Boolean = marker.isFile && File(rootfs, "usr/bin/apt-get").isFile

    fun availableLabel(): String = formatBytes(StatFs(context.filesDir.path).availableBytes)

    fun install() {
        if (installed()) {
            log("Le bureau est déjà installé.")
            return
        }

        val free = StatFs(context.filesDir.path).availableBytes
        if (free < MIN_FREE_BYTES) {
            throw IllegalStateException(
                "Espace insuffisant : ${formatBytes(free)} libres, " +
                    "${formatBytes(MIN_FREE_BYTES)} nécessaires.",
            )
        }

        stage("Lecture du catalogue DroidDeck…")
        val runtime = DroidDeck.runtime()
        log("Système : ${runtime.name} (${runtime.release}, ${formatBytes(runtime.size)}).")

        if (rootfs.exists()) {
            stage("Nettoyage d’une installation incomplète…")
            rootfs.deleteRecursively()
        }
        rootfs.mkdirs()
        cache.mkdirs()

        val runtimeArchive = File(cache, "runtime-${runtime.sha256}.tar.zst")
        download("Système Ubuntu", runtime.url, runtimeArchive, runtime.sha256, runtime.size)
        stage("Extraction du système Ubuntu…")
        TarZst.extract(runtimeArchive, rootfs) { read -> progress(read, runtime.size) }
        runtimeArchive.delete()
        log("Système Ubuntu extrait.")

        val desktop = DroidDeck.desktopPack(rootfs)
        log("Bureau KDE : ${desktop.tag} (${formatBytes(desktop.size)}).")
        val desktopArchive = File(cache, "desktop-${desktop.sha256}.tar.zst")
        download("Bureau KDE", desktop.url, desktopArchive, desktop.sha256, desktop.size)
        stage("Installation du bureau KDE…")
        TarZst.extract(desktopArchive, rootfs) { read -> progress(read, desktop.size) }
        desktopArchive.delete()
        DroidDeck.applyRemovals(rootfs)

        marker.parentFile?.mkdirs()
        marker.writeText("${runtime.release}\n${desktop.tag}\n")
        log("Bureau Ubuntu KDE installé.")
    }

    private fun download(label: String, url: String, target: File, sha256: String, size: Long) {
        stage("Téléchargement : $label (${formatBytes(size)})…")
        Downloader.download(url, target, sha256, size) { done, total ->
            progress(done, total)
        }
        log("$label vérifié (SHA-256).")
    }

    companion object {
        /** Système (1,2 Go) + bureau (2,9 Go) + archives (1,2 Go) + marge. */
        private const val MIN_FREE_BYTES = 7L * 1024 * 1024 * 1024

        fun formatBytes(bytes: Long): String {
            if (bytes <= 0) {
                return "0 Mo"
            }
            val units = arrayOf("o", "Ko", "Mo", "Go", "To")
            var value = bytes.toDouble()
            var unit = 0
            while (value >= 1024 && unit < units.lastIndex) {
                value /= 1024
                unit += 1
            }
            return if (unit <= 1) {
                String.format(Locale.FRANCE, "%.0f %s", value, units[unit])
            } else {
                String.format(Locale.FRANCE, "%.1f %s", value, units[unit])
            }
        }
    }
}
