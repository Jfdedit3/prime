package io.github.jfdedit3.ubuntukde

import android.app.Activity
import android.app.AlertDialog
import android.graphics.Color
import android.os.Bundle
import android.os.Looper
import android.view.View
import android.view.WindowManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.ProgressBar
import android.widget.TextView
import io.github.jfdedit3.ubuntukde.install.RuntimeInstaller
import io.github.jfdedit3.ubuntukde.session.GuestSession
import java.text.SimpleDateFormat
import java.util.ArrayDeque
import java.util.Date
import java.util.Locale

class MainActivity : Activity() {
    private lateinit var panel: View
    private lateinit var viewer: View
    private lateinit var web: WebView
    private lateinit var statusView: TextView
    private lateinit var progress: ProgressBar
    private lateinit var logView: TextView
    private lateinit var btnInstall: Button
    private lateinit var btnStart: Button
    private lateinit var btnStop: Button
    private lateinit var btnViewer: Button

    private lateinit var installer: RuntimeInstaller
    private lateinit var session: GuestSession

    private val lines = ArrayDeque<String>()
    private var busy = false
    private var viewerVisible = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        panel = findViewById(R.id.panel)
        viewer = findViewById(R.id.viewer)
        web = findViewById(R.id.web)
        statusView = findViewById(R.id.status)
        progress = findViewById(R.id.progress)
        logView = findViewById(R.id.log)
        btnInstall = findViewById(R.id.btn_install)
        btnStart = findViewById(R.id.btn_start)
        btnStop = findViewById(R.id.btn_stop)
        btnViewer = findViewById(R.id.btn_viewer)

        installer = RuntimeInstaller(this, ::log, ::setStage, ::setProgress)
        session = GuestSession(this, ::log)

        web.setBackgroundColor(Color.BLACK)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            setSupportZoom(false)
            builtInZoomControls = false
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val host = request.url.host
                return host != "127.0.0.1" && host != "localhost"
            }
        }

        btnInstall.setOnClickListener { confirmInstall() }
        btnStart.setOnClickListener { startDesktop() }
        btnStop.setOnClickListener { stopDesktop() }
        btnViewer.setOnClickListener { showViewer() }
        findViewById<Button>(R.id.btn_quit_viewer).setOnClickListener { hideViewer() }

        log("Ubuntu KDE ${BuildConfig.VERSION_NAME}")
        refresh()
    }

    private fun confirmInstall() {
        val free = installer.availableLabel()
        AlertDialog.Builder(this)
            .setTitle(R.string.install_confirm_title)
            .setMessage(getString(R.string.install_confirm_body, free))
            .setPositiveButton(R.string.install_confirm_yes) { _, _ -> install() }
            .setNegativeButton(R.string.cancel, null)
            .show()
    }

    private fun install() {
        if (busy) {
            return
        }
        busy = true
        refresh()
        Thread {
            try {
                installer.install()
                log("Installation terminée.")
            } catch (error: Exception) {
                showError(error.message ?: error.toString())
            } finally {
                busy = false
                runOnUiThread { refresh() }
            }
        }.start()
    }

    private fun startDesktop() {
        if (session.isRunning) {
            showViewer()
            return
        }
        if (busy) {
            return
        }
        busy = true
        refresh()
        session.start(
            onStage = { text -> runOnUiThread { statusView.text = text } },
            onReady = {
                busy = false
                refresh()
                showViewer()
            },
            onError = { message ->
                busy = false
                refresh()
                showError(message)
            },
        )
    }

    private fun stopDesktop() {
        busy = true
        refresh()
        session.stop()
        hideViewer()
        busy = false
        refresh()
    }

    private fun showViewer() {
        if (!session.isRunning) {
            return
        }
        if (web.url == null) {
            web.loadUrl(VIEWER_URL)
        }
        panel.visibility = View.GONE
        viewer.visibility = View.VISIBLE
        viewerVisible = true
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    private fun hideViewer() {
        viewer.visibility = View.GONE
        panel.visibility = View.VISIBLE
        viewerVisible = false
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    private fun refresh() {
        val installed = installer.installed()
        btnInstall.visibility = if (installed) View.GONE else View.VISIBLE
        btnStart.isEnabled = installed && !busy && !session.isRunning
        btnStop.isEnabled = session.isRunning && !busy
        btnViewer.visibility = if (session.isRunning && !viewerVisible) View.VISIBLE else View.GONE

        if (!busy) {
            progress.visibility = View.GONE
            statusView.text = when {
                session.isRunning -> getString(R.string.ready)
                installed -> getString(R.string.status_installed)
                else -> getString(R.string.not_installed)
            }
        }
    }

    private fun setStage(text: String) {
        runOnUiThread {
            statusView.text = text
            progress.visibility = View.VISIBLE
            progress.isIndeterminate = true
        }
    }

    private fun setProgress(done: Long, total: Long) {
        runOnUiThread {
            progress.visibility = View.VISIBLE
            progress.isIndeterminate = false
            if (total > 0) {
                val value = (done.toDouble() / total.toDouble() * progress.max).toInt()
                progress.progress = value.coerceIn(0, progress.max)
            }
        }
    }

    private fun log(message: String) {
        val entry = "${SimpleDateFormat("HH:mm:ss", Locale.FRANCE).format(Date())}  $message"
        if (Looper.myLooper() == Looper.getMainLooper()) {
            appendLog(entry)
        } else {
            runOnUiThread { appendLog(entry) }
        }
    }

    private fun appendLog(entry: String) {
        lines.addLast(entry)
        while (lines.size > 400) {
            lines.removeFirst()
        }
        logView.text = lines.joinToString("\n")
    }

    private fun showError(message: String) {
        log("Erreur : $message")
        runOnUiThread {
            if (isFinishing) {
                return@runOnUiThread
            }
            AlertDialog.Builder(this)
                .setTitle(R.string.error)
                .setMessage(message)
                .setPositiveButton(android.R.string.ok, null)
                .show()
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (viewerVisible) {
            hideViewer()
        } else {
            super.onBackPressed()
        }
    }

    override fun onDestroy() {
        if (isFinishing) {
            session.stop()
        }
        super.onDestroy()
    }

    private companion object {
        const val VIEWER_URL =
            "http://127.0.0.1:6080/vnc.html?autoconnect=true&resize=scale" +
                "&reconnect=true&path=websockify&show_dot=true"
    }
}
