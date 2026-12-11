using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Windows.Forms;

namespace PrimeVideoDesktop;

internal sealed class SettingsForm : Form
{
    private static readonly (string Value, string Label)[] EngineOptions =
    {
        ("auto", "Automatique (Edge en priorité)"),
        ("edge", "Microsoft Edge"),
        ("chrome", "Google Chrome"),
    };

    private readonly ComboBox _engine = new();
    private readonly DarkCheckBox _topMost = new();
    private readonly DarkCheckBox _awake = new();
    private readonly DarkCheckBox _openOnStart = new();
    private readonly DarkCheckBox _startWithWindows = new();
    private readonly TextBox _profilePath = new();
    private readonly Func<(bool Ok, string? Message)> _resetSession;

    public SettingsForm(Settings draft, IReadOnlyList<EngineInfo> engines, Func<(bool Ok, string? Message)> resetSession)
    {
        _resetSession = resetSession;
        Draft = draft;

        Text = "Paramètres — " + AppInfo.Name;
        Icon = AppInfo.AppIcon;
        Font = Theme.Body;
        BackColor = Theme.Window;
        ForeColor = Theme.Text;
        ClientSize = new Size(640, 600);
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        StartPosition = FormStartPosition.CenterParent;
        ShowInTaskbar = false;
        AutoScaleDimensions = new SizeF(96f, 96f);
        AutoScaleMode = AutoScaleMode.Dpi;
        AutoScroll = true;
        KeyPreview = true;

        var title = Theme.Label("Paramètres", Theme.H1, Theme.Text, 28, 20, 400, 30);
        var subtitle = Theme.Label("Réglages du lecteur et de cette application.", Theme.Body, Theme.Muted, 28, 54, 560, 20);

        var sectionReader = Theme.Label("LECTEUR", Theme.SmallBold, Theme.Muted, 28, 92, 200, 16);
        var engineLabel = Theme.Label("Navigateur utilisé pour la lecture", Theme.Body, Theme.Text, 28, 116, 400, 20);

        _engine.Bounds = new Rectangle(28, 140, 330, 28);
        _engine.DropDownStyle = ComboBoxStyle.DropDownList;
        _engine.FlatStyle = FlatStyle.Flat;
        _engine.BackColor = Theme.Surface;
        _engine.ForeColor = Theme.Text;
        _engine.Font = Theme.Body;

        foreach (var option in EngineOptions)
        {
            var suffix = option.Value switch
            {
                "edge" => engines.Any(e => e.Kind == "edge") ? string.Empty : " (non installé)",
                "chrome" => engines.Any(e => e.Kind == "chrome") ? string.Empty : " (non installé)",
                _ => string.Empty,
            };
            _engine.Items.Add(option.Label + suffix);
        }

        var engineIndex = Array.FindIndex(EngineOptions, o => o.Value == draft.Engine);
        _engine.SelectedIndex = engineIndex >= 0 ? engineIndex : 0;
        _engine.SelectedIndexChanged += (_, _) => UpdateProfilePath();

        var engineInfo = engines.Count == 0
            ? "Aucun navigateur compatible détecté."
            : "Détecté : " + string.Join("  ·  ", engines.Select(e => e.Summary));

        var engineHint = Theme.Label(engineInfo, Theme.Small, Theme.Muted, 28, 172, 584, 18);

        _topMost.Text = "Toujours au-dessus des autres fenêtres";
        _topMost.Bounds = new Rectangle(28, 202, 460, 24);
        _topMost.Checked = draft.AlwaysOnTop;

        _awake.Text = "Garder l'écran allumé pendant la lecture";
        _awake.Bounds = new Rectangle(28, 230, 460, 24);
        _awake.Checked = draft.KeepScreenAwake;

        _openOnStart.Text = "Ouvrir le lecteur au démarrage de l'application";
        _openOnStart.Bounds = new Rectangle(28, 258, 460, 24);
        _openOnStart.Checked = draft.OpenPlayerOnStart;

        var divider1 = Theme.Divider(28, 294, 584);

        var sectionStartup = Theme.Label("DÉMARRAGE", Theme.SmallBold, Theme.Muted, 28, 308, 200, 16);
        _startWithWindows.Text = "Lancer avec Windows (réduit dans la zone de notification)";
        _startWithWindows.Bounds = new Rectangle(28, 332, 520, 24);
        _startWithWindows.Checked = draft.StartWithWindows;

        var divider2 = Theme.Divider(28, 368, 584);

        var sectionData = Theme.Label("DONNÉES", Theme.SmallBold, Theme.Muted, 28, 382, 200, 16);
        var profileLabel = Theme.Label("Dossier de session (cookies, connexion)", Theme.Body, Theme.Text, 28, 406, 400, 20);

        _profilePath.Bounds = new Rectangle(28, 428, 430, 26);
        _profilePath.ReadOnly = true;
        _profilePath.BorderStyle = BorderStyle.FixedSingle;
        _profilePath.BackColor = Theme.Surface;
        _profilePath.ForeColor = Theme.Muted;
        _profilePath.Font = Theme.Body;

        var openFolder = new FlatButton
        {
            Text = "Ouvrir",
            Bounds = new Rectangle(468, 427, 100, 28),
        };
        openFolder.Click += (_, _) => OpenDataFolder();

        var reset = new FlatButton
        {
            Text = "Réinitialiser la session",
            Danger = true,
            Bounds = new Rectangle(28, 466, 208, 34),
        };
        reset.Click += (_, _) => ResetSession();

        var resetHint = Theme.Label(
            "Supprime la connexion au compte et les cookies du lecteur. Le dossier est recréé au prochain lancement.",
            Theme.Small,
            Theme.Muted,
            248,
            470,
            364,
            36);

        var divider3 = Theme.Divider(28, 512, 584);
        var version = Theme.Label($"Version {AppInfo.Version}  ·  Projet non officiel, non affilié à Amazon.", Theme.Small, Theme.Muted, 28, 524, 340, 36);

        var cancel = new FlatButton
        {
            Text = "Annuler",
            Bounds = new Rectangle(400, 530, 100, 36),
        };
        cancel.Click += (_, _) => Close();

        var save = new FlatButton
        {
            Text = "Enregistrer",
            Primary = true,
            Bounds = new Rectangle(512, 530, 100, 36),
        };
        save.Click += (_, _) => Save();

        Controls.AddRange(new Control[]
        {
            title,
            subtitle,
            sectionReader,
            engineLabel,
            _engine,
            engineHint,
            _topMost,
            _awake,
            _openOnStart,
            divider1,
            sectionStartup,
            _startWithWindows,
            divider2,
            sectionData,
            profileLabel,
            _profilePath,
            openFolder,
            reset,
            resetHint,
            divider3,
            version,
            cancel,
            save,
        });

        KeyDown += (_, e) =>
        {
            if (e.KeyCode == Keys.Escape)
            {
                Close();
            }
        };

        UpdateProfilePath();
    }

    public Settings Draft { get; }

    private string SelectedEngine => EngineOptions[_engine.SelectedIndex < 0 ? 0 : _engine.SelectedIndex].Value;

    private void UpdateProfilePath()
    {
        var kind = SelectedEngine;
        if (kind == "auto")
        {
            kind = EngineDetector.FindEdge() is not null ? "edge" : "chrome";
        }

        _profilePath.Text = AppPaths.ProfileDir(kind);
    }

    protected override void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        Theme.FitToScreen(this);
    }

    private void OpenDataFolder()
    {
        try
        {
            Directory.CreateDirectory(AppPaths.DataDir);
            Process.Start(new ProcessStartInfo("explorer.exe", "\"" + AppPaths.DataDir + "\"") { UseShellExecute = true });
        }
        catch (Exception ex)
        {
            Log.Error("Ouverture du dossier impossible", ex);
            MessageBox.Show(this, "Impossible d'ouvrir le dossier :\n" + ex.Message, AppInfo.Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private void ResetSession()
    {
        var answer = MessageBox.Show(
            this,
            "Réinitialiser la session ?\n\nLe lecteur va se fermer et la connexion au compte sera supprimée. " +
            "Vous devrez vous reconnecter à Prime Video.",
            AppInfo.Name,
            MessageBoxButtons.YesNo,
            MessageBoxIcon.Warning,
            MessageBoxDefaultButton.Button2);

        if (answer != DialogResult.Yes)
        {
            return;
        }

        var (ok, message) = _resetSession();
        if (ok)
        {
            MessageBox.Show(this, "La session a été réinitialisée.", AppInfo.Name, MessageBoxButtons.OK, MessageBoxIcon.Information);
            Draft.FirstRun = true;
        }
        else
        {
            MessageBox.Show(this, "La réinitialisation a échoué :\n" + message, AppInfo.Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private void Save()
    {
        Draft.Engine = SelectedEngine;
        Draft.AlwaysOnTop = _topMost.Checked;
        Draft.KeepScreenAwake = _awake.Checked;
        Draft.OpenPlayerOnStart = _openOnStart.Checked;
        Draft.StartWithWindows = _startWithWindows.Checked;
        DialogResult = DialogResult.OK;
        Close();
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        NativeMethods.UseDarkTitleBar(Handle);
        NativeMethods.UseRoundedCorners(Handle);
    }
}
