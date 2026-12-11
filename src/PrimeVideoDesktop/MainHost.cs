using System;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using WinTimer = System.Windows.Forms.Timer;

namespace PrimeVideoDesktop;

/// <summary>Chef d'orchestre : icône de notification, lecteur, commandes média, réglages.</summary>
internal sealed class MainHost : ApplicationContext
{
    private readonly Settings _settings;
    private readonly TrayController _tray;
    private readonly SleepBlocker _sleepBlocker = new();
    private readonly WinTimer _tick = new() { Interval = 1000 };
    private readonly WinTimer _quitTimer = new() { Interval = 60 };
    private readonly bool _startInTray;
    private readonly bool _openHome;

    private PlayerSession? _session;
    private MediaBridge? _media;
    private HomeForm? _home;
    private bool _quitting;
    private bool _pollBusy;
    private bool _sessionReset;
    private volatile bool _focusRequested;
    private int _tickCount;

    public MainHost(string[] args)
    {
        _settings = Settings.Load();
        _startInTray = args.Contains("--tray", StringComparer.OrdinalIgnoreCase);
        _openHome = args.Contains("--home", StringComparer.OrdinalIgnoreCase);

        _tray = new TrayController();
        WireTray();
        _tray.SetTopChecked(_settings.AlwaysOnTop);
        _tray.SetAwakeChecked(_settings.KeepScreenAwake);
        _tray.SetPlayerRunning(false, null);

        _tick.Tick += (_, _) => OnTick();
        _tick.Start();

        _quitTimer.Tick += (_, _) =>
        {
            _quitTimer.Stop();
            Quit();
        };

        if (!_settings.FirstRun)
        {
            StartupRegistration.Apply(_settings.StartWithWindows);
        }

        Log.Info($"Mode : tray={_startInTray}, home={_openHome}, premierLancement={_settings.FirstRun}");

        if (_startInTray)
        {
            return;
        }

        var engine = EngineDetector.Resolve(_settings.Engine);
        if (_openHome || _settings.FirstRun || !_settings.OpenPlayerOnStart || engine is null)
        {
            ShowHome(engine);
        }
        else
        {
            StartPlayer();
        }
    }

    public void FocusApp()
    {
        _focusRequested = true;
    }

    private void WireTray()
    {
        _tray.OpenRequested += () =>
        {
            if (_session is { IsRunning: true })
            {
                _session.Activate();
            }
            else
            {
                StartPlayer();
            }
        };

        _tray.HomeRequested += () => ShowHome(EngineDetector.Resolve(_settings.Engine));
        _tray.SettingsRequested += ShowSettings;
        _tray.QuitRequested += Quit;
        _tray.ToggleTopRequested += ToggleTopMost;
        _tray.ToggleAwakeRequested += ToggleAwake;
        _tray.TogglePlayRequested += async () => await RunMediaAsync(m => m.TogglePlayAsync());
        _tray.SeekBackRequested += async () => await RunMediaAsync(m => m.SeekAsync(-10));
        _tray.SeekForwardRequested += async () => await RunMediaAsync(m => m.SeekAsync(10));
        _tray.ToggleMuteRequested += async () => await RunMediaAsync(m => m.ToggleMuteAsync());
        _tray.TogglePipRequested += async () => await RunMediaAsync(m => m.TogglePipAsync());
        _tray.ToggleFullscreenRequested += async () => await RunMediaAsync(m => m.ToggleFullscreenAsync());
        _tray.ReloadRequested += async () =>
        {
            if (_media is { IsConnected: true } media)
            {
                await media.ReloadAsync();
            }
        };
    }

    private void OnTick()
    {
        if (_quitting)
        {
            return;
        }

        if (_focusRequested)
        {
            _focusRequested = false;
            if (_session is { IsRunning: true })
            {
                _session.Activate();
                _home?.Hide();
            }
            else
            {
                ShowHome(EngineDetector.Resolve(_settings.Engine));
            }
        }

        _tickCount++;
        if (_tickCount % 3 == 0)
        {
            _ = PollMediaAsync();
        }
    }

    private void ShowHome(EngineInfo? engine, string? message = null, bool isError = true)
    {
        if (_home is null || _home.IsDisposed)
        {
            _home = new HomeForm(_settings, engine);
            _home.OpenRequested += OnHomeOpenRequested;
            _home.SettingsRequested += ShowSettings;
            _home.FormClosing += OnHomeClosing;
            _home.FormClosed += OnHomeClosed;
        }
        else
        {
            _home.UpdateEngine(engine);
        }

        _home.TopMost = _settings.AlwaysOnTop;
        _home.SetMessage(message, isError);
        if (!_home.Visible)
        {
            _home.Show();
        }

        if (_home.WindowState == FormWindowState.Minimized)
        {
            _home.WindowState = FormWindowState.Normal;
        }

        _home.Activate();
        _home.BringToFront();
    }

    private void OnHomeOpenRequested()
    {
        _settings.FirstRun = false;
        _settings.OpenPlayerOnStart = _home?.OpenOnStart ?? _settings.OpenPlayerOnStart;
        _settings.Save();
        _home?.Hide();
        StartPlayer();
    }

    private void OnHomeClosing(object? sender, FormClosingEventArgs e)
    {
        if (_quitting)
        {
            return;
        }

        if (_session is { IsRunning: true })
        {
            e.Cancel = true;
            _home?.Hide();
        }
    }

    private void OnHomeClosed(object? sender, FormClosedEventArgs e)
    {
        if (_quitting || _session is { IsRunning: true })
        {
            return;
        }

        _quitTimer.Start();
    }

    private void StartPlayer()
    {
        if (_session is { IsRunning: true })
        {
            _session.Activate();
            return;
        }

        var engine = EngineDetector.Resolve(_settings.Engine);
        if (engine is null)
        {
            ShowHome(null, "Microsoft Edge est introuvable. Installez Microsoft Edge, puis réessayez.");
            return;
        }

        if (_session is not null)
        {
            _session.Dispose();
            _session = null;
        }

        var port = PortFinder.GetFreePort();
        var session = new PlayerSession(_settings, engine, port);
        session.WindowReady += _ => OnPlayerWindowReady();
        session.Exited += OnPlayerExited;

        if (!session.Start(out var error))
        {
            session.Dispose();
            ShowHome(engine, $"Impossible de lancer {engine.DisplayName} : {error}");
            return;
        }

        _session = session;
        _tray.SetPlayerRunning(true, engine.Summary);
        _tray.SetTooltip("Prime Video · chargement…");
        StartMedia(port);
    }

    private void OnPlayerWindowReady()
    {
        _session?.ApplyAppIcon();
        _session?.ApplyAlwaysOnTop(_settings.AlwaysOnTop);
        _tray.SetTooltip("Prime Video" + (string.IsNullOrWhiteSpace(_session?.EngineSummary) ? string.Empty : " · " + _session!.EngineSummary));
        _home?.Hide();
    }

    private void OnPlayerExited()
    {
        Log.Info("Lecteur fermé");
        var closedSession = _session;
        var failedToShow = closedSession is { WindowHandle: 0 } &&
                           DateTime.UtcNow - closedSession.StartedAtUtc < TimeSpan.FromSeconds(30);

        StopMedia();
        _tray.SetPlayerRunning(false, null);
        _sleepBlocker.SetActive(false);
        closedSession?.Dispose();
        _session = null;
        _settings.Save();

        if (failedToShow)
        {
            ShowHome(
                EngineDetector.Resolve(_settings.Engine),
                "Le lecteur s'est fermé avant d'afficher sa fenêtre. Vérifiez qu'aucune fenêtre Microsoft Edge n'utilise déjà le profil de session, puis réessayez.");
            return;
        }

        if (_home is { Visible: true, IsDisposed: false })
        {
            _home.SetMessage(null);
            _home.UpdateEngine(EngineDetector.Resolve(_settings.Engine));
            return;
        }

        Quit();
    }

    private void StartMedia(int port)
    {
        StopMedia();
        var media = new MediaBridge(port);
        media.ConnectionChanged += connected => Log.Info("Connexion média : " + (connected ? "établie" : "perdue"));
        _media = media;
        media.Start();
    }

    private void StopMedia()
    {
        var media = _media;
        _media = null;
        if (media is null)
        {
            return;
        }

        _ = media.DisposeAsync().AsTask().ContinueWith(
            task =>
            {
                if (task.Exception is not null)
                {
                    Log.Warn("Arrêt du connecteur média : " + task.Exception.GetBaseException().Message);
                }
            },
            TaskScheduler.Default);
    }

    private async Task RunMediaAsync(Func<MediaBridge, Task> action)
    {
        var media = _media;
        if (media is not { IsConnected: true })
        {
            return;
        }

        try
        {
            await action(media);
        }
        catch (Exception ex)
        {
            Log.Warn("Commande média refusée : " + ex.Message);
        }

        await PollMediaAsync();
    }

    private async Task PollMediaAsync()
    {
        if (_pollBusy || _quitting)
        {
            return;
        }

        _pollBusy = true;
        try
        {
            var running = _session is { IsRunning: true };
            MediaInfo? info = null;
            var media = _media;

            if (running && media is { IsConnected: true })
            {
                info = await media.GetStateAsync();
            }

            if (_quitting)
            {
                return;
            }

            _tray.SetMedia(info, _media?.IsConnected == true);

            if (running)
            {
                _tray.SetTooltip(BuildTooltip(info));
                _sleepBlocker.SetActive(_settings.KeepScreenAwake && (info?.IsPlaying ?? true));
            }
            else
            {
                _sleepBlocker.SetActive(false);
            }
        }
        catch (Exception ex)
        {
            Log.Warn("Actualisation média : " + ex.Message);
        }
        finally
        {
            _pollBusy = false;
        }
    }

    private static string BuildTooltip(MediaInfo? info)
    {
        var title = string.IsNullOrWhiteSpace(info?.Title) ? "Prime Video" : info!.Title.Trim();
        if (title.Length > 42)
        {
            title = title[..39] + "…";
        }

        if (info is not { HasVideo: true })
        {
            return title;
        }

        var state = info.Paused ? "en pause" : $"{FormatTime(info.Position)} / {FormatTime(info.Duration)}";
        return $"{title} · {state}";
    }

    private static string FormatTime(double seconds)
    {
        if (double.IsNaN(seconds) || double.IsInfinity(seconds) || seconds < 0)
        {
            seconds = 0;
        }

        var time = TimeSpan.FromSeconds(seconds);
        return time.TotalHours >= 1 ? time.ToString(@"h\:mm\:ss") : time.ToString(@"m\:ss");
    }

    private void ToggleTopMost()
    {
        _settings.AlwaysOnTop = !_settings.AlwaysOnTop;
        _settings.Save();
        _tray.SetTopChecked(_settings.AlwaysOnTop);
        _session?.ApplyAlwaysOnTop(_settings.AlwaysOnTop);
    }

    private void ToggleAwake()
    {
        _settings.KeepScreenAwake = !_settings.KeepScreenAwake;
        _settings.Save();
        _tray.SetAwakeChecked(_settings.KeepScreenAwake);
        if (!_settings.KeepScreenAwake)
        {
            _sleepBlocker.SetActive(false);
        }
    }

    private void ShowSettings()
    {
        var draft = _settings.Clone();
        using var dialog = new SettingsForm(draft, EngineDetector.Available(), ResetSession);
        dialog.TopMost = _settings.AlwaysOnTop;
        var owner = _home is { Visible: true, IsDisposed: false } ? _home : null;
        var result = owner is null ? dialog.ShowDialog() : dialog.ShowDialog(owner);

        if (_sessionReset && !_quitting)
        {
            _sessionReset = false;
            ShowHome(EngineDetector.Resolve(_settings.Engine), "Session réinitialisée. Reconnectez-vous à Prime Video.", isError: false);
        }

        if (result != DialogResult.OK)
        {
            return;
        }

        var engineChanged = !string.Equals(_settings.Engine, draft.Engine, StringComparison.OrdinalIgnoreCase);

        _settings.Engine = draft.Engine;
        _settings.AlwaysOnTop = draft.AlwaysOnTop;
        _settings.KeepScreenAwake = draft.KeepScreenAwake;
        _settings.OpenPlayerOnStart = draft.OpenPlayerOnStart;
        _settings.StartWithWindows = draft.StartWithWindows;
        _settings.FirstRun = draft.FirstRun;
        _settings.Save();

        StartupRegistration.Apply(_settings.StartWithWindows);
        _tray.SetTopChecked(_settings.AlwaysOnTop);
        _tray.SetAwakeChecked(_settings.KeepScreenAwake);
        _session?.ApplyAlwaysOnTop(_settings.AlwaysOnTop);

        if (!_settings.KeepScreenAwake)
        {
            _sleepBlocker.SetActive(false);
        }

        _home?.UpdateEngine(EngineDetector.Resolve(_settings.Engine));

        if (engineChanged && _session is { IsRunning: true })
        {
            _tray.ShowInfo("Lecteur actif", "Fermez puis rouvrez le lecteur pour utiliser le nouveau navigateur.");
        }
    }

    private (bool Ok, string? Message) ResetSession()
    {
        try
        {
            StopMedia();
            if (_session is not null)
            {
                _session.Close();
                _session.Dispose();
                _session = null;
            }

            _tray.SetPlayerRunning(false, null);
            _sleepBlocker.SetActive(false);

            foreach (var kind in new[] { EngineDetector.EdgeKind, EngineDetector.ChromeKind })
            {
                var folder = AppPaths.ProfileDir(kind);
                if (Directory.Exists(folder))
                {
                    Directory.Delete(folder, true);
                }
            }

            _sessionReset = true;
            Log.Info("Session du lecteur réinitialisée");
            return (true, null);
        }
        catch (Exception ex)
        {
            Log.Error("Réinitialisation de session impossible", ex);
            return (false, ex.Message);
        }
    }

    public void Quit()
    {
        if (_quitting)
        {
            return;
        }

        _quitting = true;
        Log.Info("Arrêt demandé");

        try
        {
            _tick.Stop();
            _quitTimer.Stop();
        }
        catch
        {
        }

        StopMedia();
        if (_session is not null)
        {
            _session.CaptureWindowState();
            _session.Close();
            _session.Dispose();
            _session = null;
        }

        _settings.Save();
        _sleepBlocker.SetActive(false);
        ExitThread();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            try
            {
                _tick.Stop();
                _tick.Dispose();
                _quitTimer.Dispose();
            }
            catch
            {
            }

            try
            {
                _sleepBlocker.Dispose();
            }
            catch
            {
            }

            try
            {
                var media = _media;
                _media = null;
                if (media is not null)
                {
                    _ = media.DisposeAsync().AsTask();
                }
            }
            catch
            {
            }

            try
            {
                _session?.Dispose();
                _session = null;
            }
            catch
            {
            }

            try
            {
                if (_home is { IsDisposed: false })
                {
                    _home.Dispose();
                }
            }
            catch
            {
            }

            try
            {
                _tray.Dispose();
            }
            catch
            {
            }
        }

        base.Dispose(disposing);
    }
}
