using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Windows.Forms;

namespace PrimeVideoDesktop;

internal static class Theme
{
    public static readonly Color Window = Color.FromArgb(15, 23, 30);
    public static readonly Color Surface = Color.FromArgb(22, 34, 44);
    public static readonly Color SurfaceAlt = Color.FromArgb(28, 43, 56);
    public static readonly Color Border = Color.FromArgb(34, 51, 63);
    public static readonly Color Text = Color.FromArgb(243, 246, 248);
    public static readonly Color Muted = Color.FromArgb(141, 162, 176);
    public static readonly Color Accent = Color.FromArgb(0, 168, 225);
    public static readonly Color AccentHover = Color.FromArgb(34, 192, 245);
    public static readonly Color AccentText = Color.FromArgb(6, 28, 38);
    public static readonly Color Danger = Color.FromArgb(255, 180, 169);
    public static readonly Color DangerSurface = Color.FromArgb(58, 29, 27);
    public static readonly Color DangerBorder = Color.FromArgb(107, 48, 43);

    public static readonly Font H1 = new("Segoe UI Semibold", 16f, FontStyle.Regular, GraphicsUnit.Point);
    public static readonly Font H2 = new("Segoe UI Semibold", 11f, FontStyle.Regular, GraphicsUnit.Point);
    public static readonly Font Body = new("Segoe UI", 9.75f, FontStyle.Regular, GraphicsUnit.Point);
    public static readonly Font BodyBold = new("Segoe UI Semibold", 9.75f, FontStyle.Regular, GraphicsUnit.Point);
    public static readonly Font Small = new("Segoe UI", 8.25f, FontStyle.Regular, GraphicsUnit.Point);
    public static readonly Font SmallBold = new("Segoe UI Semibold", 8.25f, FontStyle.Regular, GraphicsUnit.Point);
    public static readonly Font Button = new("Segoe UI Semibold", 9.75f, FontStyle.Regular, GraphicsUnit.Point);

    public static GraphicsPath RoundedRect(Rectangle bounds, int radius)
    {
        var path = new GraphicsPath();
        var d = radius * 2;
        if (d <= 0 || bounds.Width <= d || bounds.Height <= d)
        {
            path.AddRectangle(bounds);
            return path;
        }

        path.AddArc(bounds.X, bounds.Y, d, d, 180, 90);
        path.AddArc(bounds.Right - d, bounds.Y, d, d, 270, 90);
        path.AddArc(bounds.Right - d, bounds.Bottom - d, d, d, 0, 90);
        path.AddArc(bounds.X, bounds.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }

    public static Label Label(string text, Font font, Color color, int x, int y, int width, int height)
    {
        return new Label
        {
            Text = text,
            Font = font,
            ForeColor = color,
            BackColor = Color.Transparent,
            Bounds = new Rectangle(x, y, width, height),
            AutoSize = false,
            TextAlign = ContentAlignment.TopLeft,
            UseMnemonic = false,
        };
    }

    public static Panel Divider(int x, int y, int width)
    {
        return new Panel
        {
            Bounds = new Rectangle(x, y, width, 1),
            BackColor = Border,
        };
    }

    /// <summary>Réduit une fenêtre pour qu'elle tienne dans l'écran (petits portables, forte mise à l'échelle).</summary>
    public static void FitToScreen(Form form)
    {
        var area = Screen.FromControl(form).WorkingArea;
        var maxWidth = Math.Max(480, area.Width - 32);
        var maxHeight = Math.Max(360, area.Height - 32);

        if (form.Width > maxWidth)
        {
            form.Width = maxWidth;
        }

        if (form.Height > maxHeight)
        {
            form.Height = maxHeight;
        }
    }
}

internal sealed class FlatButton : Control
{
    private bool _hover;
    private bool _pressed;

    public FlatButton()
    {
        SetStyle(
            ControlStyles.AllPaintingInWmPaint |
            ControlStyles.OptimizedDoubleBuffer |
            ControlStyles.ResizeRedraw |
            ControlStyles.UserPaint |
            ControlStyles.SupportsTransparentBackColor,
            true);
        DoubleBuffered = true;
        BackColor = Color.Transparent;
        ForeColor = Theme.Text;
        Font = Theme.Button;
        Cursor = Cursors.Hand;
        TabStop = true;
        Height = 36;
    }

    public bool Primary { get; set; }

    public bool Danger { get; set; }

    protected override void OnMouseEnter(EventArgs e)
    {
        _hover = true;
        Invalidate();
        base.OnMouseEnter(e);
    }

    protected override void OnMouseLeave(EventArgs e)
    {
        _hover = false;
        _pressed = false;
        Invalidate();
        base.OnMouseLeave(e);
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        if (e.Button == MouseButtons.Left)
        {
            _pressed = true;
            Focus();
            Invalidate();
        }

        base.OnMouseDown(e);
    }

    protected override void OnMouseUp(MouseEventArgs e)
    {
        _pressed = false;
        Invalidate();
        base.OnMouseUp(e);
    }

    protected override void OnGotFocus(EventArgs e)
    {
        Invalidate();
        base.OnGotFocus(e);
    }

    protected override void OnLostFocus(EventArgs e)
    {
        Invalidate();
        base.OnLostFocus(e);
    }

    protected override void OnKeyDown(KeyEventArgs e)
    {
        if (e.KeyCode is Keys.Space or Keys.Enter)
        {
            _pressed = true;
            Invalidate();
        }

        base.OnKeyDown(e);
    }

    protected override void OnKeyUp(KeyEventArgs e)
    {
        if (e.KeyCode is Keys.Space or Keys.Enter)
        {
            _pressed = false;
            Invalidate();
            OnClick(EventArgs.Empty);
            e.Handled = true;
        }

        base.OnKeyUp(e);
    }

    protected override void OnTextChanged(EventArgs e)
    {
        Invalidate();
        base.OnTextChanged(e);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;

        var bounds = new Rectangle(0, 0, Width - 1, Height - 1);
        if (bounds.Width <= 0 || bounds.Height <= 0)
        {
            return;
        }

        Color background;
        Color textColor;
        Color borderColor;

        if (Primary)
        {
            background = _pressed ? Theme.Accent : _hover ? Theme.AccentHover : Theme.Accent;
            textColor = Theme.AccentText;
            borderColor = background;
        }
        else if (Danger)
        {
            background = _pressed || _hover ? Theme.DangerSurface : Color.FromArgb(42, 24, 23);
            textColor = Theme.Danger;
            borderColor = Theme.DangerBorder;
        }
        else
        {
            background = _pressed ? Theme.Border : _hover ? Theme.SurfaceAlt : Theme.Surface;
            textColor = Theme.Text;
            borderColor = _hover ? Color.FromArgb(52, 76, 92) : Theme.Border;
        }

        using var path = Theme.RoundedRect(bounds, 6);
        using (var fill = new SolidBrush(background))
        {
            g.FillPath(fill, path);
        }

        if (!Primary)
        {
            using var pen = new Pen(borderColor);
            g.DrawPath(pen, path);
        }

        if (Focused && ShowFocusCues)
        {
            var focusRect = Rectangle.Inflate(bounds, -3, -3);
            using var focusPath = Theme.RoundedRect(focusRect, 4);
            using var pen = new Pen(Primary ? Color.FromArgb(80, Theme.AccentText) : Theme.Accent);
            g.DrawPath(pen, focusPath);
        }

        TextRenderer.DrawText(
            g,
            Text,
            Font,
            new Rectangle(6, 0, Width - 12, Height),
            Enabled ? textColor : Theme.Muted,
            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
    }
}

internal sealed class DarkCheckBox : Control
{
    private bool _checked;

    public DarkCheckBox()
    {
        SetStyle(
            ControlStyles.AllPaintingInWmPaint |
            ControlStyles.OptimizedDoubleBuffer |
            ControlStyles.ResizeRedraw |
            ControlStyles.UserPaint |
            ControlStyles.SupportsTransparentBackColor,
            true);
        DoubleBuffered = true;
        BackColor = Color.Transparent;
        ForeColor = Theme.Text;
        Font = Theme.Body;
        Cursor = Cursors.Hand;
        TabStop = true;
        Height = 24;
    }

    public bool Checked
    {
        get => _checked;
        set
        {
            if (_checked == value)
            {
                return;
            }

            _checked = value;
            Invalidate();
            CheckedChanged?.Invoke(this, EventArgs.Empty);
        }
    }

    public event EventHandler? CheckedChanged;

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;

        var box = new Rectangle(1, Math.Max(0, (Height - 18) / 2), 18, 18);
        using var path = Theme.RoundedRect(box, 4);
        using (var fill = new SolidBrush(_checked ? Theme.Accent : Theme.Surface))
        {
            g.FillPath(fill, path);
        }

        if (!_checked)
        {
            using var pen = new Pen(Theme.Border);
            g.DrawPath(pen, path);
        }
        else
        {
            using var pen = new Pen(Theme.AccentText, 2f)
            {
                StartCap = LineCap.Round,
                EndCap = LineCap.Round,
                LineJoin = LineJoin.Round,
            };
            g.DrawLines(
                pen,
                new[]
                {
                    new PointF(box.Left + 4.5f, box.Top + 9.5f),
                    new PointF(box.Left + 7.5f, box.Top + 12.5f),
                    new PointF(box.Left + 13.5f, box.Top + 5.5f),
                });
        }

        if (Focused && ShowFocusCues)
        {
            using var focusPath = Theme.RoundedRect(Rectangle.Inflate(box, 2, 2), 5);
            using var pen = new Pen(Theme.Accent);
            g.DrawPath(pen, focusPath);
        }

        var textRect = new Rectangle(box.Right + 10, 0, Math.Max(0, Width - box.Right - 10), Height);
        TextRenderer.DrawText(
            g,
            Text,
            Font,
            textRect,
            Enabled ? ForeColor : Theme.Muted,
            TextFormatFlags.VerticalCenter | TextFormatFlags.Left | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
    }

    protected override void OnClick(EventArgs e)
    {
        Checked = !Checked;
        base.OnClick(e);
    }

    protected override bool IsInputKey(Keys keyData)
    {
        return keyData is Keys.Space or Keys.Enter || base.IsInputKey(keyData);
    }

    protected override void OnKeyDown(KeyEventArgs e)
    {
        if (e.KeyCode is Keys.Space or Keys.Enter)
        {
            Checked = !Checked;
            e.Handled = true;
        }

        base.OnKeyDown(e);
    }

    protected override void OnGotFocus(EventArgs e)
    {
        Invalidate();
        base.OnGotFocus(e);
    }

    protected override void OnLostFocus(EventArgs e)
    {
        Invalidate();
        base.OnLostFocus(e);
    }
}
