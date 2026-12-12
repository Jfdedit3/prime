package io.github.jfdedit3.ubuntukde.install

import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** Téléchargement reprenable, vérifié par SHA-256. */
object Downloader {
    private const val USER_AGENT = "UbuntuKDE/1.0 (Android)"
    private const val BUFFER = 64 * 1024

    fun download(
        url: String,
        target: File,
        sha256: String,
        size: Long,
        onProgress: (Long, Long) -> Unit = { _, _ -> },
    ) {
        if (target.isFile && target.length() == size && sha256File(target).equals(sha256, true)) {
            onProgress(size, size)
            return
        }

        target.parentFile?.mkdirs()
        val part = File(target.path + ".part")
        if (part.isFile && part.length() > size) {
            part.delete()
        }
        val existing = if (part.isFile) part.length() else 0L

        val connection = (URL(url).openConnection() as HttpURLConnection).apply {
            instanceFollowRedirects = true
            connectTimeout = 30_000
            readTimeout = 60_000
            setRequestProperty("User-Agent", USER_AGENT)
            setRequestProperty("Accept", "application/octet-stream")
            if (existing > 0) {
                setRequestProperty("Range", "bytes=$existing-")
            }
        }

        try {
            val code = connection.responseCode
            if (code !in 200..299) {
                throw IOException("Téléchargement impossible (HTTP $code) : $url")
            }
            val append = existing > 0 && code == HttpURLConnection.HTTP_PARTIAL
            if (!append && part.isFile) {
                part.delete()
            }
            val start = if (append) existing else 0L
            var copied = start

            connection.inputStream.use { input ->
                FileOutputStream(part, append).use { output ->
                    val buffer = ByteArray(BUFFER)
                    var lastReport = -1L
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) {
                            break
                        }
                        output.write(buffer, 0, count)
                        copied += count
                        if (size > 0 && copied - lastReport >= 4L * 1024 * 1024) {
                            lastReport = copied
                            onProgress(copied, size)
                        }
                    }
                }
            }
            onProgress(size, size)
        } finally {
            connection.disconnect()
        }

        val actual = sha256File(part)
        if (!actual.equals(sha256, true)) {
            part.delete()
            throw IOException("Le fichier téléchargé est corrompu (SHA-256 différent). Réessaie.")
        }
        if (size > 0 && part.length() != size) {
            part.delete()
            throw IOException("Taille inattendue : ${part.length()} octets au lieu de $size.")
        }

        target.delete()
        if (!part.renameTo(target)) {
            throw IOException("Impossible de déplacer le fichier téléchargé.")
        }
    }

    fun fetchText(url: String, limit: Int = 1 shl 20): String {
        val connection = (URL(url).openConnection() as HttpURLConnection).apply {
            instanceFollowRedirects = true
            connectTimeout = 20_000
            readTimeout = 30_000
            setRequestProperty("User-Agent", USER_AGENT)
            setRequestProperty("Accept", "application/json")
        }
        try {
            val code = connection.responseCode
            if (code !in 200..299) {
                throw IOException("HTTP $code : $url")
            }
            return connection.inputStream.use { input -> readLimited(input, limit) }
        } finally {
            connection.disconnect()
        }
    }

    fun sha256File(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(BUFFER)
            while (true) {
                val count = input.read(buffer)
                if (count < 0) {
                    break
                }
                digest.update(buffer, 0, count)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    private fun readLimited(input: InputStream, limit: Int): String {
        val output = StringBuilder()
        val buffer = ByteArray(8 * 1024)
        var total = 0
        while (true) {
            val count = input.read(buffer)
            if (count < 0) {
                break
            }
            total += count
            if (total > limit) {
                throw IOException("Réponse trop volumineuse.")
            }
            output.append(String(buffer, 0, count, Charsets.UTF_8))
        }
        return output.toString()
    }
}
