package io.github.jfdedit3.ubuntukde.install

import io.airlift.compress.zstd.ZstdOutputStream
import org.apache.commons.compress.archivers.tar.TarArchiveEntry
import org.apache.commons.compress.archivers.tar.TarArchiveOutputStream
import org.apache.commons.compress.archivers.tar.TarConstants
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.io.IOException
import java.nio.file.Files

class TarZstTest {
    @Test
    fun `extrait fichiers, lien dur, lien symbolique et droits`() {
        val work = Files.createTempDirectory("tarzst").toFile()
        try {
            val archive = File(work, "pack.tar.zst")
            pack(
                archive,
                listOf(
                    Entry("usr/", null, 493, TarConstants.LF_DIR),
                    Entry("usr/bin/hello", "bonjour", 493),
                    Entry("./etc/os-release", "Ubuntu 26.04", 420),
                    Entry("usr/bin/hello2", "usr/bin/hello", 493, TarConstants.LF_LINK),
                    Entry("usr/bin/alias", "hello", 511, TarConstants.LF_SYMLINK),
                ),
            )

            val destination = File(work, "rootfs")
            TarZst.extract(archive, destination)

            assertEquals("bonjour", File(destination, "usr/bin/hello").readText())
            assertTrue(File(destination, "usr/bin/hello").canExecute())
            assertEquals("Ubuntu 26.04", File(destination, "etc/os-release").readText())
            assertEquals("bonjour", File(destination, "usr/bin/hello2").readText())
            assertTrue(File(destination, "usr/bin/hello2").canExecute())

            val alias = File(destination, "usr/bin/alias").toPath()
            assertTrue(Files.isSymbolicLink(alias))
            assertEquals("hello", Files.readSymbolicLink(alias).toString())
            assertEquals("bonjour", File(destination, "usr/bin/alias").readText())
        } finally {
            work.deleteRecursively()
        }
    }

    @Test
    fun `refuse un chemin hors de la destination`() {
        val work = Files.createTempDirectory("tarzst-escape").toFile()
        try {
            val archive = File(work, "evil.tar.zst")
            pack(archive, listOf(Entry("../evil.txt", "x", 420)))
            assertThrows(IOException::class.java) {
                TarZst.extract(archive, File(work, "rootfs"))
            }
        } finally {
            work.deleteRecursively()
        }
    }

    private data class Entry(
        val name: String,
        val content: String?,
        val mode: Int,
        val linkFlag: Byte = TarConstants.LF_NORMAL,
    )

    private fun pack(archive: File, entries: List<Entry>) {
        val tarFile = File(archive.parentFile, "${archive.name}.tar")
        TarArchiveOutputStream(tarFile.outputStream().buffered()).use { tar ->
            tar.setLongFileMode(TarArchiveOutputStream.LONGFILE_POSIX)
            for (entry in entries) {
                val tarEntry = TarArchiveEntry(entry.name, entry.linkFlag)
                tarEntry.mode = entry.mode
                if (entry.linkFlag == TarConstants.LF_LINK || entry.linkFlag == TarConstants.LF_SYMLINK) {
                    tarEntry.linkName = entry.content
                    tarEntry.setSize(0)
                } else if (entry.linkFlag == TarConstants.LF_DIR) {
                    tarEntry.setSize(0)
                } else {
                    val bytes = entry.content!!.toByteArray()
                    tarEntry.setSize(bytes.size.toLong())
                }
                tar.putArchiveEntry(tarEntry)
                if (tarEntry.isFile && entry.linkFlag != TarConstants.LF_LINK && entry.linkFlag != TarConstants.LF_SYMLINK) {
                    tar.write(entry.content!!.toByteArray())
                }
                tar.closeArchiveEntry()
            }
        }
        ZstdOutputStream(archive.outputStream().buffered()).use { zstd ->
            tarFile.inputStream().use { input -> input.copyTo(zstd) }
        }
        tarFile.delete()
    }
}
