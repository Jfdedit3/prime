using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;
using WinTimer = System.Windows.Forms.Timer;

namespace PrimeVideoDesktop;

/// <summary>
/// Lance le lecteur (Microsoft Edge ou Google Chrome en mode application) avec un
/// profil isolé, puis surveille sa fenêtre : premier plan, toujours au-dessus,
/// géométrie, arrêt.
/// </summary>
internal sealed class PlayerSession : IDisposable
{
    private readonly Settings _settings;
    private readonly EngineInfo _engine;
    private readonly WinTimer _windowTimer = new() { Interval = 700 };
    private readonly WinTimer _geometryTimer = new() { Interval = 5000 };
    private readonly Icon _windowIcon = AppInfo.AppIcon;
    private Process? _process;
    private bool _disposed;
    private bool _exitRaised;
    private int _missingWindowTicks;

    public PlayerSession(Settings settings, EngineInfo engine, int debugPort)
    {
        _settings = settings;
        _engine = engine;
        DebugPort = debugPort;

        _windowTimer.Tick += (_, _) => WatchWindow();
        _geometryTimer.Tick += (_, _) => CaptureWindowState();
    }

    public int DebugPort { get; }

    public DateTime StartedAtUtc { get; } = DateTime.UtcNow;

    public IntPtr WindowHandle { get; private set; }

    public string ProfileDirectory => AppPaths.ProfileDir(_engine.Kind);

    public string EngineSummary => _engine.Summary;

    public bool IsRunning
    {
        get
        {
            try
            {
                return _process is { HasExited: false };
            }
            catch
            {
                return false;
            }
        }
    }

    public event Action<IntPtr>? WindowReady;

    public event Action? Exited;

    public bool Start(out string? error)
    {
        error = null;

        try
        {
            Directory.CreateDirectory(ProfileDirectory);
            MarkProfileAsInitialized();

            var startInfo = new ProcessStartInfo(_engine.ExePath)
            {
                UseShellExecute = false,
                WorkingDirectory = ProfileDirectory,
            };

            startInfo.ArgumentList.Add("--app=" + AppInfo.Url);
            startInfo.ArgumentList.Add("--user-data-dir=" + ProfileDirectory);
            startInfo.ArgumentList.Add("--no-first-run");
            startInfo.ArgumentList.Add("--no-default-browser-check");
            startInfo.ArgumentList.Add("--remote-debugging-port=" + DebugPort);
            startInfo.ArgumentList.Add("--disable-background-mode");

            if (_settings.WindowWidth >= 640 && _settings.WindowHeight >= 400)
            {
                startInfo.ArgumentList.Add($"--window-size={_settings.WindowWidth},{_settings.WindowHeight}");
                if (_settings.WindowLeft != int.MinValue &&
                    _settings.WindowTop != int.MinValue &&
                    IsOnScreen(_settings.WindowLeft, _settings.WindowTop, _settings.WindowWidth, _settings.WindowHeight))
                {
                    startInfo.ArgumentList.Add($"--window-position={_settings.WindowLeft},{_settings.WindowTop}");
                }
            }

            if (_settings.WindowMaximized || _settings.WindowWidth <= 0)
            {
                startInfo.ArgumentList.Add("--start-maximized");
            }

            _process = Process.Start(startInfo);
            if (_process is null)
            {
                error = "Le navigateur n'a pas démarré.";
                return false;
            }

            Log.Info($"Lecteur lancé : {_engine.Summary} (pid {_process.Id})");
            _windowTimer.Start();
            _geometryTimer.Start();
            return true;
        }
        catch (Exception ex)
        {
            Log.Error("Lancement du lecteur impossible", ex);
            error = ex.Message;
            return false;
        }
    }

    public void Activate()
    {
        var handle = WindowHandle;
        if (handle == IntPtr.Zero || !NativeMethods.IsWindow(handle))
        {
            return;
        }

        try
        {
            if (NativeMethods.IsIconic(handle))
            {
                NativeMethods.ShowWindow(handle, NativeMethods.SwRestore);
            }

            NativeMethods.AllowSetForegroundWindow(-1);
            NativeMethods.SetForegroundWindow(handle);
        }
        catch (Exception ex)
        {
            Log.Warn("Mise au premier plan impossible : " + ex.Message);
        }
    }

    /// <summary>Remplace l'icône de la fenêtre du lecteur par celle de l'application.</summary>
    public void ApplyAppIcon()
    {
        var handle = WindowHandle;
        if (handle == IntPtr.Zero || !NativeMethods.IsWindow(handle))
        {
            return;
        }

        try
        {
            NativeMethods.SendMessage(handle, NativeMethods.WmSetIcon, new IntPtr(1), _windowIcon.Handle);
            NativeMethods.SendMessage(handle, NativeMethods.WmSetIcon, IntPtr.Zero, _windowIcon.Handle);
        }
        catch (Exception ex)
        {
            Log.Warn("Icône de fenêtre non appliquée : " + ex.Message);
        }
    }

    private static bool IsOnScreen(int left, int top, int width, int height)
    {
        var bounds = new System.Drawing.Rectangle(left, top, width, height);
        foreach (var screen in System.Windows.Forms.Screen.AllScreens)
        {
            if (screen.WorkingArea.IntersectsWith(bounds))
            {
                return true;
            }
        }

        return false;
    }

    public void ApplyAlwaysOnTop(bool enabled)
    {
        var handle = WindowHandle;
        if (handle == IntPtr.Zero || !NativeMethods.IsWindow(handle))
        {
            return;
        }

        try
        {
            NativeMethods.SetWindowPos(
                handle,
                enabled ? NativeMethods.HwndTopMost : NativeMethods.HwndNoTopMost,
                0,
                0,
                0,
                0,
                NativeMethods.SwpNoMove | NativeMethods.SwpNoSize | NativeMethods.SwpNoActivate);
        }
        catch (Exception ex)
        {
            Log.Warn("Changement de priorité de fenêtre impossible : " + ex.Message);
        }
    }

    public void CaptureWindowState()
    {
        var handle = WindowHandle;
        if (handle == IntPtr.Zero || !NativeMethods.IsWindow(handle) || NativeMethods.IsIconic(handle))
        {
            return;
        }

        try
        {
            var maximized = NativeMethods.IsZoomed(handle);
            _settings.WindowMaximized = maximized;

            if (!maximized &&
                NativeMethods.GetWindowRect(handle, out var rect) &&
                rect.Width > 400 &&
                rect.Height > 300)
            {
                _settings.WindowWidth = rect.Width;
                _settings.WindowHeight = rect.Height;
                _settings.WindowLeft = rect.Left;
                _settings.WindowTop = rect.Top;
            }
        }
        catch (Exception ex)
        {
            Log.Warn("Lecture de la géométrie impossible : " + ex.Message);
        }
    }

    /// <summary>Évite l'assistant de premier lancement du navigateur sur un profil neuf.</summary>
    private void MarkProfileAsInitialized()
    {
        try
        {
            var marker = Path.Combine(ProfileDirectory, "First Run");
            if (!File.Exists(marker))
            {
                File.WriteAllBytes(marker, Array.Empty<byte>());
            }
        }
        catch (Exception ex)
        {
            Log.Warn("Marqueur de profil impossible : " + ex.Message);
        }
    }

    private void WatchWindow()
    {
        try
        {
            if (_process is null)
            {
                return;
            }

            if (_process.HasExited)
            {
                RaiseExited();
                return;
            }

            if (WindowHandle != IntPtr.Zero && !NativeMethods.IsWindow(WindowHandle))
            {
                WindowHandle = IntPtr.Zero;
                _missingWindowTicks++;
                if (_missingWindowTicks >= 3)
                {
                    Log.Info("Fenêtre du lecteur fermée");
                    RaiseExited();
                    return;
                }
            }
            else if (WindowHandle != IntPtr.Zero)
            {
                _missingWindowTicks = 0;
            }

            if (WindowHandle == IntPtr.Zero)
            {
                var handle = FindMainWindow(_process.Id);
                if (handle != IntPtr.Zero)
                {
                    WindowHandle = handle;
                    Log.Info("Fenêtre du lecteur trouvée");
                    WindowReady?.Invoke(handle);
                }
            }
        }
        catch (Exception ex)
        {
            Log.Warn("Surveillance du lecteur : " + ex.Message);
        }
    }

    private void RaiseExited()
    {
        if (_exitRaised)
        {
            return;
        }

        _exitRaised = true;
        CaptureWindowState();
        StopTimers();
        Exited?.Invoke();
    }

    private static IntPtr FindMainWindow(int processId)
    {
        IntPtr found = IntPtr.Zero;

        try
        {
            using var process = Process.GetProcessById(processId);
            process.Refresh();
            var main = process.MainWindowHandle;
            if (main != IntPtr.Zero && NativeMethods.IsWindowVisible(main))
            {
                return main;
            }
        }
        catch
        {
        }

        try
        {
            NativeMethods.EnumWindows(
                (handle, _) =>
                {
                    NativeMethods.GetWindowThreadProcessId(handle, out var owner);
                    if (owner != (uint)processId || !NativeMethods.IsWindowVisible(handle))
                    {
                        return true;
                    }

                    if (NativeMethods.GetWindowTextLength(handle) == 0)
                    {
                        return true;
                    }

                    var className = new System.Text.StringBuilder(64);
                    NativeMethods.GetClassName(handle, className, className.Capacity);
                    if (className.ToString().Contains("Chrome_WidgetWin", StringComparison.Ordinal))
                    {
                        found = handle;
                        return false;
                    }

                    return true;
                },
                IntPtr.Zero);
        }
        catch (Exception ex)
        {
            Log.Warn("Recherche de fenêtre : " + ex.Message);
        }

        return found;
    }

    public void Close()
    {
        try
        {
            if (_process is { HasExited: false } process)
            {
                CaptureWindowState();
                process.CloseMainWindow();
                if (!process.WaitForExit(4000))
                {
                    process.Kill(entireProcessTree: false);
                }
            }
        }
        catch (Exception ex)
        {
            Log.Warn("Fermeture du lecteur impossible : " + ex.Message);
        }
    }

    private void StopTimers()
    {
        _windowTimer.Stop();
        _geometryTimer.Stop();
    }

    public void Dispose()
    {
        if (_disposed)
        {
            return;
        }

        _disposed = true;
        StopTimers();
        _windowTimer.Dispose();
        _geometryTimer.Dispose();
        _process?.Dispose();
        _process = null;
    }
}
