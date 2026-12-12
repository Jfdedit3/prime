package io.github.jfdedit3.ubuntukde.install

import org.junit.Assert.assertEquals
import org.junit.Test
import java.nio.file.Files

class DownloaderTest {
    @Test
    fun `calcule le SHA-256 en minuscules`() {
        val file = Files.createTempFile("sha", ".txt").toFile()
        try {
            file.writeText("abc")
            assertEquals(
                "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
                Downloader.sha256File(file),
            )
        } finally {
            file.delete()
        }
    }
}
