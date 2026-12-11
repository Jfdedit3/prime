using System;
using System.Drawing;
using System.Windows.Forms;

namespace PrimeVideoDesktop;

internal sealed class TrayController : IDisposable
{
    private readonly NotifyIcon _icon;
    private readonly ContextMenuStrip _menu;
    private readonly ToolStripMenuItem _open;
    private readonly ToolStripMenuItem _playPause;
    private readonly ToolStripMenuItem _back;
    private readonly ToolStripMenuItem _forward;
    private readonly ToolStripMenuItem _mute;
    private readonly ToolStripMenuItem _pip;
    private readonly ToolStripMenuItem _fullscreen;
    private readonly ToolStripMenuItem _reload;
    private readonly ToolStripMenuItem _top;
    private readonly ToolStripMenuItem _awake;
    private readonly ToolStripMenuItem _home;
    private readonly ToolStripMenuItem _settings;
    private readonly ToolStripMenuItem _quit;

    public TrayController()
    {
        _open = Item("Ouvrir Prime Video", bold: true);
        _playPause = Item("Lecture / Pause");
        _back = Item("Reculer de 10 s");
        _forward = Item("Avancer de 10 s");
        _mute = Item("Couper le son");
        _pip = Item("Image dans l'image");
        _fullscreen = Item("Plein écran");
        _reload = Item("Recharger la page");
        _top = Item("Toujours au-dessus : non");
        _awake = Item("Écran allumé : oui");
        _home = Item("Accueil");
        _settings = Item("Paramètres…");
        _quit = Item("Quitter");

        _menu = new ContextMenuStrip
        {
            ShowImageMargin = false,
            ShowCheckMargin = false,
            BackColor = Theme.Surface,
            ForeColor = Theme.Text,
            Font = Theme.Body,
            Renderer = new DarkMenuRenderer(),
            Padding = new Padding(2, 4, 2, 4),
        };

        _menu.Items.AddRange(new ToolStripItem[]
        {
            _open,
            new ToolStripSeparator(),
            _playPause,
            _back,
            _forward,
            _mute,
            _pip,
            _fullscreen,
            _reload,
            new ToolStripSeparator(),
            _top,
            _awake,
            new ToolStripSeparator(),
            _home,
            _settings,
            new ToolStripSeparator(),
            _quit,
        });

        _open.Click += (_, _) => OpenRequested?.Invoke();
        _playPause.Click += (_, _) => TogglePlayRequested?.Invoke();
        _back.Click += (_, _) => SeekBackRequested?.Invoke();
        _forward.Click += (_, _) => SeekForwardRequested?.Invoke();
        _mute.Click += (_, _) => ToggleMuteRequested?.Invoke();
        _pip.Click += (_, _) => TogglePipRequested?.Invoke();
        _fullscreen.Click += (_, _) => ToggleFullscreenRequested?.Invoke();
        _reload.Click += (_, _) => ReloadRequested?.Invoke();
        _top.Click += (_, _) => ToggleTopRequested?.Invoke();
        _awake.Click += (_, _) => ToggleAwakeRequested?.Invoke();
        _home.Click += (_, _) => HomeRequested?.Invoke();
        _settings.Click += (_, _) => SettingsRequested?.Invoke();
        _quit.Click += (_, _) => QuitRequested?.Invoke();

        _icon = new NotifyIcon
        {
            Icon = AppInfo.AppIcon,
            Text = AppInfo.Name,
            Visible = true,
            ContextMenuStrip = _menu,
        };

        _icon.DoubleClick += (_, _) => OpenRequested?.Invoke();
        SetPlayerRunning(false, null);
        SetMedia(null, false);
    }

    public event Action? OpenRequested;

    public event Action? TogglePlayRequested;

    public event Action? SeekBackRequested;

    public event Action? SeekForwardRequested;

    public event Action? ToggleMuteRequested;

    public event Action? TogglePipRequested;

    public event Action? ToggleFullscreenRequested;

    public event Action? ReloadRequested;

    public event Action? ToggleTopRequested;

    public event Action? ToggleAwakeRequested;

    public event Action? HomeRequested;

    public event Action? SettingsRequested;

    public event Action? QuitRequested;

    private static ToolStripMenuItem Item(string text, bool bold = false)
    {
        return new ToolStripMenuItem(text)
        {
            ForeColor = Theme.Text,
            Font = bold ? Theme.BodyBold : Theme.Body,
            Padding = new Padding(6, 5, 14, 5),
        };
    }

    public void SetPlayerRunning(bool running, string? engine)
    {
        _open.Text = running ? "Afficher le lecteur" : "Ouvrir Prime Video";
        if (!running)
        {
            SetMedia(null, false);
            SetTooltip(AppInfo.Name);
        }
        else
        {
            SetTooltip(engine is null ? AppInfo.Name : $"Prime Video · {engine}");
        }
    }

    public void SetTopChecked(bool enabled)
    {
        _top.Text = enabled ? "Toujours au-dessus : oui" : "Toujours au-dessus : non";
    }

    public void SetAwakeChecked(bool enabled)
    {
        _awake.Text = enabled ? "Écran allumé : oui" : "Écran allumé : non";
    }

    public void SetMedia(MediaInfo? info, bool connected)
    {
        var usable = connected && info is { HasVideo: true };
        _playPause.Enabled = usable;
        _back.Enabled = usable;
        _forward.Enabled = usable;
        _mute.Enabled = usable;
        _pip.Enabled = usable;
        _fullscreen.Enabled = usable;
        _reload.Enabled = connected;

        _playPause.Text = info is { HasVideo: true, Paused: false } ? "Mettre en pause" : "Lire";
        _mute.Text = info?.Muted == true ? "Rétablir le son" : "Couper le son";
        _pip.Text = info?.InPip == true ? "Quitter l'image dans l'image" : "Image dans l'image";
    }

    public void SetTooltip(string text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            text = AppInfo.Name;
        }

        if (text.Length > 60)
        {
            text = text[..57] + "…";
        }

        _icon.Text = text;
    }

    public void ShowInfo(string title, string message)
    {
        try
        {
            _icon.ShowBalloonTip(3000, title, message, ToolTipIcon.Info);
        }
        catch
        {
        }
    }

    public void Dispose()
    {
        _icon.Visible = false;
        _menu.Dispose();
        _icon.Dispose();
    }

    private sealed class DarkMenuRenderer : ToolStripProfessionalRenderer
    {
        public DarkMenuRenderer()
            : base(new DarkColorTable())
        {
            RoundedEdges = false;
        }

        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e)
        {
            e.TextColor = !e.Item.Enabled
                ? Color.FromArgb(110, 127, 139)
                : e.Item.Selected ? Color.White : Theme.Text;

            base.OnRenderItemText(e);
        }

        protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs e)
        {
            var bounds = new Rectangle(Point.Empty, e.Item.Size);
            using var brush = new SolidBrush(e.Item.Selected ? Theme.SurfaceAlt : Theme.Surface);
            e.Graphics.FillRectangle(brush, bounds);

            if (e.Item.Selected)
            {
                using var pen = new Pen(Theme.Border);
                e.Graphics.DrawLine(pen, bounds.Left + 6, bounds.Bottom - 1, bounds.Right - 6, bounds.Bottom - 1);
            }
        }

        protected override void OnRenderSeparator(ToolStripSeparatorRenderEventArgs e)
        {
            var bounds = e.Item.Bounds;
            using var pen = new Pen(Theme.Border);
            e.Graphics.DrawLine(pen, 8, bounds.Height / 2, e.Item.Width - 8, bounds.Height / 2);
        }

        private sealed class DarkColorTable : ProfessionalColorTable
        {
            public override Color ToolStripDropDownBackground => Theme.Surface;
            public override Color ImageMarginGradientBegin => Theme.Surface;
            public override Color ImageMarginGradientMiddle => Theme.Surface;
            public override Color ImageMarginGradientEnd => Theme.Surface;
            public override Color MenuBorder => Theme.Border;
            public override Color MenuItemBorder => Theme.Border;
            public override Color MenuItemSelected => Theme.SurfaceAlt;
            public override Color MenuItemSelectedGradientBegin => Theme.SurfaceAlt;
            public override Color MenuItemSelectedGradientEnd => Theme.SurfaceAlt;
            public override Color SeparatorDark => Theme.Border;
            public override Color SeparatorLight => Theme.Border;
        }
    }
}
