using System;
using System.Drawing;
using System.Windows.Forms;

namespace PrimeVideoDesktop;

internal sealed class HomeForm : Form
{
    private readonly Label _status;
    private readonly Label _detail;
    private readonly Label _message;
    private readonly DarkCheckBox _autoOpen;

    public HomeForm(Settings settings, EngineInfo? engine)
    {
        Text = AppInfo.Name;
        Icon = AppInfo.AppIcon;
        Font = Theme.Body;
        BackColor = Theme.Window;
        ForeColor = Theme.Text;
        ClientSize = new Size(680, 524);
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        MinimizeBox = true;
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleDimensions = new SizeF(96f, 96f);
        AutoScaleMode = AutoScaleMode.Dpi;
        AutoScroll = true;
        KeyPreview = true;

        var iconBox = new PictureBox
        {
            Bounds = new Rectangle(28, 26, 44, 44),
            SizeMode = PictureBoxSizeMode.Zoom,
            Image = AppInfo.AppIcon.ToBitmap(),
            BackColor = Color.Transparent,
        };

        var title = Theme.Label(AppInfo.Name, Theme.H1, Theme.Text, 84, 26, 420, 28);
        var subtitle = Theme.Label(AppInfo.Tagline, Theme.Body, Theme.Muted, 86, 56, 420, 20);
        var divider1 = Theme.Divider(28, 96, 624);
        var section = Theme.Label("LECTEUR", Theme.SmallBold, Theme.Muted, 28, 112, 200, 16);

        _status = Theme.Label("Recherche du navigateur…", Theme.H2, Theme.Text, 28, 134, 624, 24);
        _detail = Theme.Label(string.Empty, Theme.Small, Theme.Muted, 28, 162, 624, 18);
        _detail.AutoEllipsis = true;

        var open = new FlatButton
        {
            Text = "Ouvrir Prime Video",
            Primary = true,
            Bounds = new Rectangle(28, 194, 232, 44),
        };
        open.Click += (_, _) => OpenRequested?.Invoke();

        var settingsButton = new FlatButton
        {
            Text = "Paramètres",
            Bounds = new Rectangle(272, 194, 148, 44),
        };
        settingsButton.Click += (_, _) => SettingsRequested?.Invoke();

        _autoOpen = new DarkCheckBox
        {
            Text = "Ouvrir le lecteur au démarrage de l'application",
            Bounds = new Rectangle(28, 258, 460, 24),
            Checked = settings.OpenPlayerOnStart,
        };

        _message = Theme.Label(string.Empty, Theme.Body, Theme.Danger, 28, 294, 624, 34);
        _message.Visible = false;

        var divider2 = Theme.Divider(28, 342, 624);
        var note = Theme.Label(
            "Ce projet n'est pas affilié à Amazon. Prime Video protège ses vidéos avec un système " +
            "anti-copie (DRM Widevine) : la lecture passe par Microsoft Edge, le navigateur officiel " +
            "installé sur votre PC. Un abonnement Amazon Prime actif est nécessaire. Aucun flux ni " +
            "contenu protégé n'est copié, enregistré ou contourné.",
            Theme.Small,
            Theme.Muted,
            28,
            356,
            624,
            78);

        var version = Theme.Label($"Version {AppInfo.Version}  ·  Données : {AppPaths.DataDir}", Theme.Small, Theme.Muted, 28, 480, 420, 18);

        var close = new FlatButton
        {
            Text = "Fermer",
            Bounds = new Rectangle(560, 472, 92, 34),
        };
        close.Click += (_, _) => Close();

        Controls.AddRange(new Control[]
        {
            iconBox,
            title,
            subtitle,
            divider1,
            section,
            _status,
            _detail,
            open,
            settingsButton,
            _autoOpen,
            _message,
            divider2,
            note,
            version,
            close,
        });

        UpdateEngine(engine);
        KeyDown += (_, e) =>
        {
            if (e.KeyCode == Keys.Escape)
            {
                Close();
            }
        };
    }

    public bool OpenOnStart => _autoOpen.Checked;

    public event Action? OpenRequested;

    public event Action? SettingsRequested;

    public void UpdateEngine(EngineInfo? engine)
    {
        if (engine is null)
        {
            _status.Text = "Microsoft Edge est introuvable";
            _status.ForeColor = Theme.Danger;
            _detail.Text = "Installez Microsoft Edge (https://www.microsoft.com/edge), puis relancez l'application.";
            return;
        }

        _status.ForeColor = Theme.Text;
        _status.Text = $"{engine.DisplayName} {engine.VersionOrUnknown} — prêt";
        _detail.Text = "Session : " + PathDisplay(AppPaths.ProfileDir(engine.Kind));

        static string PathDisplay(string path) =>
            path.Replace(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "%LOCALAPPDATA%");
    }

    public void SetMessage(string? message, bool isError = true)
    {
        _message.Text = message ?? string.Empty;
        _message.ForeColor = isError ? Theme.Danger : Theme.Accent;
        _message.Visible = !string.IsNullOrWhiteSpace(message);
    }

    protected override void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        AutoScroll = true;
        Theme.FitToScreen(this);
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        NativeMethods.UseDarkTitleBar(Handle);
        NativeMethods.UseRoundedCorners(Handle);
    }
}
