package io.github.jfdedit3.ubuntukde.session

import android.content.Context
import android.net.ConnectivityManager
import android.os.Handler
import android.os.Looper
import java.io.File
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.TimeUnit

/**
 * Lance le bureau installé sous proot, puis attend noVNC.
 *
 * Même montage que DroidDeck : proot de leur pack, racine `files/linuxfs`,
 * faux root (`-0`) et `--link2symlink`, montages de /dev, /proc, /sys.
 */
class GuestSession(private val context: Context, private val log: (String) -> Unit) {
    private val rootfs = File(context.filesDir, "linuxfs")
    private val nativeDir = File(context.applicationInfo.nativeLibraryDir)
    private val proot = File(nativeDir, "libproot.so")
    private val loader = File(nativeDir, "libproot-loader.so")
    private val scripts = File(rootfs, "root/.ubuntukde")
    private val provisionScript = File(scripts, "provision.sh")
    private val sessionScript = File(scripts, "session.sh")
    private val main = Handler(Looper.getMainLooper())

    private var process: Process? = null
    private var onSessionEnd: ((String) -> Unit)? = null

    @Volatile
    var isRunning: Boolean = false
        private set

    fun installed(): Boolean = File(rootfs, "usr/bin/apt-get").isFile

    fun start(onStage: (String) -> Unit, onReady: () -> Unit, onError: (String) -> Unit) {
        if (isRunning) {
            onReady()
            return
        }
        if (!installed()) {
            onError("Le bureau n’est pas installé.")
            return
        }
        if (!proot.isFile || !loader.isFile) {
            onError("Le moteur proot est absent de l’application. Réinstalle l’APK.")
            return
        }

        onSessionEnd = onError
        Thread {
            try {
                stage(onStage, "Préparation du système…")
                writeResolvConf()
                writeScripts()

                if (!toolsPresent()) {
                    stage(onStage, "Installation du serveur d’affichage (apt)…")
                    val ok = runBlocking("/root/.ubuntukde/provision.sh", TimeUnit.MINUTES.toMillis(30))
                    if (!ok || !toolsPresent()) {
                        throw IOException("La préparation du bureau a échoué. Consulte le journal.")
                    }
                }

                stage(onStage, "Démarrage de KDE Plasma…")
                launchSession()
                if (!waitForPort(6080, TimeUnit.MINUTES.toMillis(3))) {
                    stop()
                    throw IOException(
                        "Le bureau n’a pas répondu. Consulte le journal " +
                            "(/root/.ubuntukde/logs dans le système).",
                    )
                }
                log("Bureau prêt sur http://127.0.0.1:6080")
                main.post(onReady)
            } catch (error: Exception) {
                val message = error.message ?: error.toString()
                log("Erreur : $message")
                stop()
                main.post { onError(message) }
            }
        }.start()
    }

    fun stop() {
        val running = process
        process = null
        isRunning = false
        onSessionEnd = null
        if (running != null) {
            running.destroy()
            if (!running.waitFor(5, TimeUnit.SECONDS)) {
                running.destroyForcibly()
            }
            log("Bureau arrêté.")
        }
    }

    private fun stage(onStage: (String) -> Unit, text: String) {
        log(text)
        main.post { onStage(text) }
    }

    private fun launchSession() {
        val builder = ProcessBuilder(command("/root/.ubuntukde/session.sh"))
        builder.redirectErrorStream(true)
        applyEnvironment(builder)
        val started = builder.start()
        process = started
        isRunning = true
        Thread {
            started.inputStream.bufferedReader().useLines { lines ->
                lines.forEach { line -> if (line.isNotBlank()) log(line) }
            }
            if (process === started) {
                isRunning = false
                process = null
                log("La session KDE s’est arrêtée.")
                main.post { onSessionEnd?.invoke("La session KDE s’est arrêtée. Consulte le journal.") }
            }
        }.start()
    }

    private fun runBlocking(script: String, timeoutMs: Long): Boolean {
        val builder = ProcessBuilder(command(script))
        builder.redirectErrorStream(true)
        applyEnvironment(builder)
        val started = builder.start()
        Thread {
            started.inputStream.bufferedReader().useLines { lines ->
                lines.forEach { line -> if (line.isNotBlank()) log(line) }
            }
        }.start()
        return started.waitFor(timeoutMs, TimeUnit.MILLISECONDS) && started.exitValue() == 0
    }

    private fun command(script: String): List<String> {
        val command = mutableListOf(
            proot.absolutePath,
            "--kill-on-exit",
            "--link2symlink",
            "-0",
            "-r",
            rootfs.absolutePath,
            "-w",
            "/root",
        )
        binds().forEach { spec ->
            command += "-b"
            command += spec
        }
        command += "/bin/bash"
        command += script
        return command
    }

    private fun binds(): List<String> {
        val result = mutableListOf("/dev", "/proc", "/sys", "/dev/urandom:/dev/random")
        val shm = File(context.noBackupFilesDir, "shm").apply { mkdirs() }
        result += "${shm.absolutePath}:/dev/shm"
        result += context.filesDir.absolutePath
        result += context.cacheDir.absolutePath
        val external = context.getExternalFilesDir(null)
        if (external != null) {
            external.mkdirs()
            result += "${external.absolutePath}:/root/Android"
        }
        val fonts = File("/system/fonts")
        if (fonts.canRead() && File(rootfs, "usr/local/share/fonts").isDirectory) {
            result += "/system/fonts:/usr/local/share/fonts/android"
        }
        return result
    }

    private fun applyEnvironment(builder: ProcessBuilder) {
        val tmp = File(context.cacheDir, "proot-tmp").apply { mkdirs() }
        builder.environment().apply {
            put("HOME", "/root")
            put("USER", "root")
            put("LOGNAME", "root")
            put("SHELL", "/bin/bash")
            put("TERM", "xterm-256color")
            put("LANG", "C.UTF-8")
            put("PATH", "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/usr/games")
            put("PROOT_TMP_DIR", tmp.absolutePath)
            put("PROOT_LOADER", loader.absolutePath)
            put("PROOT_NO_SECCOMP", "1")
            put("TMPDIR", "/tmp")
        }
    }

    private fun writeScripts() {
        scripts.mkdirs()
        copyAsset("provision.sh", provisionScript)
        copyAsset("session.sh", sessionScript)
    }

    private fun copyAsset(name: String, target: File) {
        context.assets.open(name).use { input ->
            target.outputStream().use { output -> input.copyTo(output) }
        }
        target.setReadable(true, true)
        target.setExecutable(true, true)
    }

    private fun writeResolvConf() {
        val servers = dnsServers()
        val lines = StringBuilder("# Généré par Ubuntu KDE\n")
        if (servers.isEmpty()) {
            lines.append("nameserver 1.1.1.1\nnameserver 8.8.8.8\n")
        } else {
            servers.forEach { lines.append("nameserver ").append(it).append('\n') }
        }
        val file = File(rootfs, "etc/resolv.conf")
        file.parentFile?.mkdirs()
        file.writeText(lines.toString())
    }

    private fun dnsServers(): List<String> {
        return try {
            val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val network = manager.activeNetwork ?: return emptyList()
            manager.getLinkProperties(network)?.dnsServers
                ?.mapNotNull { it.hostAddress }
                ?.filter { it.isNotBlank() }
                ?: emptyList()
        } catch (error: Exception) {
            emptyList()
        }
    }

    private fun toolsPresent(): Boolean {
        return File(rootfs, "usr/bin/startplasma-x11").canExecute() &&
            File(rootfs, "usr/bin/kwin_x11").canExecute() &&
            File(rootfs, "usr/bin/Xvnc").canExecute() &&
            File(rootfs, "usr/bin/websockify").isFile &&
            File(rootfs, "usr/bin/dbus-run-session").canExecute() &&
            File(rootfs, "usr/share/novnc/vnc.html").isFile
    }

    private fun waitForPort(port: Int, timeoutMs: Long): Boolean {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline) {
            if (!isRunning) {
                return false
            }
            try {
                Socket().use { socket ->
                    socket.connect(InetSocketAddress("127.0.0.1", port), 800)
                    return true
                }
            } catch (error: IOException) {
                // Le serveur n'écoute pas encore.
            }
            Thread.sleep(500)
        }
        return false
    }
}
