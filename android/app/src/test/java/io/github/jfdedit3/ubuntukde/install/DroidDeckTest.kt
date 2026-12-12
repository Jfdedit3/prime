package io.github.jfdedit3.ubuntukde.install

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.util.zip.GZIPOutputStream

class DroidDeckTest {
    @Test
    fun `supprime les fichiers retires par le pack du bureau`() {
        val rootfs = Files.createTempDirectory("rootfs").toFile()
        try {
            val metadata = File(rootfs, "usr/share/droiddeck/desktop/files.tsv.gz")
            metadata.parentFile.mkdirs()
            val old = File(rootfs, "usr/bin/old")
            val kept = File(rootfs, "usr/bin/kept")
            old.parentFile.mkdirs()
            old.writeText("ancien")
            kept.writeText("garde")

            GZIPOutputStream(metadata.outputStream()).bufferedWriter().use { writer ->
                writer.write("N\tF\t4\tdeadbeef\t./usr/bin/kept\n")
                writer.write("R\tF\t6\tdeadbeef\t./usr/bin/old\n")
                writer.write("C\tF\t4\tdeadbeef\t./usr/bin/kept\n")
            }

            DroidDeck.applyRemovals(rootfs)

            assertFalse("le fichier retiré doit disparaître", old.exists())
            assertTrue("le fichier ajouté doit rester", kept.exists())
        } finally {
            rootfs.deleteRecursively()
        }
    }
}
