package io.github.jfdedit3.ubuntukde.install

import io.airlift.compress.zstd.ZstdInputStream
import org.apache.commons.compress.archivers.tar.TarArchiveEntry
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.FilterInputStream
import java.io.IOException
import java.nio.file.Files
import java.nio.file.Paths

/**
 * Extrait une archive `.tar.zst` (format des packs DroidDeck) dans un dossier.
 *
 * Les liens durs sont recopiés : Android refuse `link()` dans les données de
 * l'application. Les chemins qui sortent du dossier de destination sont refusés.
 */
object TarZst {
    private const val BUFFER = 64 * 1024

    fun extract(archive: File, destination: File, onBytes: (Long) -> Unit = {}) {
        destination.mkdirs()
        val root = destination.canonicalFile
        var read = 0L
        var reported = 0L

        FileInputStream(archive).use { raw ->
            val counting = object : FilterInputStream(BufferedInputStream(raw, BUFFER)) {
                override fun read(b: ByteArray, off: Int, len: Int): Int {
                    val count = super.read(b, off, len)
                    if (count > 0) {
                        read += count
                        if (read - reported >= 8L * 1024 * 1024) {
                            reported = read
                            onBytes(read)
                        }
                    }
                    return count
                }
            }

            ZstdInputStream(counting).use { zstd ->
                TarArchiveInputStream(zstd).use { tar ->
                    var entry = tar.nextEntry
                    while (entry != null) {
                        writeEntry(tar, entry, root)
                        entry = tar.nextEntry
                    }
                }
            }
        }
        onBytes(read)
    }

    private fun writeEntry(tar: TarArchiveInputStream, entry: TarArchiveEntry, root: File) {
        val name = entry.name.removePrefix("./").trimStart('/')
        if (name.isEmpty() || name == ".") {
            return
        }

        val target = File(root, name)
        requireInside(root, target)

        when {
            entry.isDirectory -> {
                target.mkdirs()
                target.setExecutable(true, true)
            }

            entry.isSymbolicLink -> {
                val link = entry.linkName
                if (link.isNullOrBlank()) {
                    return
                }
                deleteExisting(target)
                target.parentFile?.mkdirs()
                try {
                    Files.createSymbolicLink(target.toPath(), Paths.get(link))
                } catch (error: Exception) {
                    // Certains systèmes de fichiers refusent les liens : on
                    // recopie la cible quand elle est déjà extraite.
                    val source = File(root, link.removePrefix("./").trimStart('/'))
                    if (source.isFile) {
                        source.copyTo(target, overwrite = true)
                    }
                }
            }

            entry.isLink -> {
                val source = File(root, entry.linkName.removePrefix("./").trimStart('/'))
                if (!source.isFile) {
                    return
                }
                deleteExisting(target)
                target.parentFile?.mkdirs()
                source.copyTo(target, overwrite = true)
                copyMode(entry, target)
            }

            else -> {
                deleteExisting(target)
                target.parentFile?.mkdirs()
                FileOutputStream(target).use { output ->
                    val buffer = ByteArray(BUFFER)
                    while (true) {
                        val count = tar.read(buffer, 0, buffer.size)
                        if (count < 0) {
                            break
                        }
                        if (count > 0) {
                            output.write(buffer, 0, count)
                        }
                    }
                }
                copyMode(entry, target)
                target.setLastModified(entry.modTime.time)
            }
        }
    }

    private fun copyMode(entry: TarArchiveEntry, target: File) {
        val mode = entry.mode
        if (mode and 0b001_001_001 != 0) {
            target.setExecutable(true, true)
        }
        if (mode and 0b100_000_000 != 0) {
            target.setReadable(true, true)
        }
        if (mode and 0b010_000_000 != 0) {
            target.setWritable(true, true)
        }
    }

    private fun deleteExisting(target: File) {
        if (target.isDirectory && !Files.isSymbolicLink(target.toPath())) {
            target.deleteRecursively()
        } else if (target.exists() || Files.isSymbolicLink(target.toPath())) {
            target.delete()
        }
    }

    /**
     * Contrôle lexical : les liens symboliques absolus du système invité
     * (`/usr/lib`, …) ne doivent pas être résolus sur Android.
     */
    private fun requireInside(root: File, target: File) {
        val rootPath = root.toPath().normalize().toString() + File.separator
        val targetPath = target.toPath().normalize().toString()
        if (!targetPath.startsWith(rootPath)) {
            throw IOException("Chemin hors de la destination : ${target.path}")
        }
    }
}
