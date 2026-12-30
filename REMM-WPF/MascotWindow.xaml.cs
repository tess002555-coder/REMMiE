using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Media;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Effects;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using System.Windows.Threading;
using Path = System.IO.Path;
using RemmI.Data;
using RemmI.Models;

namespace RemmI;

public partial class MascotWindow : Window, IMascotHost
{
    private const int CurrentPanelLayoutVersion = 2;
    private const double MascotImageSize = 96;
    private const double BarWidth = 42;
    private const double BarHeight = 136;
    private const uint MonitorDefaultToNearest = 2;

    private RemmSettings _settings = new();
    private PanelWindow? _panelWindow;
    private bool _positionReady;
    private bool _isPeeking;
    private double _dragStartLeft;
    private double _dragStartTop;
    private string _currentPose = "peek";
    private readonly DispatcherTimer _peekTimer = new();
    private readonly DispatcherTimer _hoverOpenTimer = new();
    private readonly DispatcherTimer _bubbleTimer = new();
    private readonly DispatcherTimer _reminderTimer = new() { Interval = TimeSpan.FromSeconds(30) };
    private readonly DispatcherTimer _alertPoseTimer = new() { Interval = TimeSpan.FromSeconds(12) };
    private readonly DispatcherTimer _gifTimer = new();
    private List<(BitmapSource Frame, int DelayMs)>? _gifFrames;
    private int _gifFrameIndex;
    private readonly HashSet<string> _sentReminders = new(StringComparer.Ordinal);
    private MediaPlayer? _alertMediaPlayer;
    private SoundPlayer? _chimePlayer;
    private MemoryStream? _chimeStream;
    private readonly ToolTip _interactionBubble;
    private readonly Border _bubbleCard;
    private readonly TextBlock _bubbleText;
    private readonly Ellipse _bubbleDotLarge;
    private readonly Ellipse _bubbleDotSmall;

    public MascotWindow()
    {
        InitializeComponent();
        (_interactionBubble, _bubbleCard, _bubbleText, _bubbleDotLarge, _bubbleDotSmall) = BuildBubbleToolTip();
        _interactionBubble.PlacementTarget = MascotSurface;
        _peekTimer.Tick += (_, _) =>
        {
            _peekTimer.Stop();
            if (!MascotSurface.IsMouseOver
                && MascotSurface.ContextMenu?.IsOpen != true
                && _panelWindow is null
                && IsImageMode
                && _settings.AutoPeekDelaySeconds > 0)
            {
                EnterPeekState(animate: true);
            }
        };
        _hoverOpenTimer.Tick += (_, _) =>
        {
            _hoverOpenTimer.Stop();
            if (MascotSurface.IsMouseOver && _panelWindow is null)
                OpenPanelWindow();
        };
        _bubbleTimer.Tick += (_, _) =>
        {
            _bubbleTimer.Stop();
            _interactionBubble.IsOpen = false;
        };
        _reminderTimer.Tick += (_, _) => CheckDeadlineReminders();
        _alertPoseTimer.Tick += (_, _) =>
        {
            _alertPoseTimer.Stop();
            if (_panelWindow is null && _currentPose == "alert")
            {
                if (!MascotSurface.IsMouseOver && IsImageMode && _settings.AutoPeekDelaySeconds > 0)
                    EnterPeekState(animate: true);
                else
                    ExitPeekState("idle", animate: false);
            }
        };
        _gifTimer.Tick += (_, _) =>
        {
            if (_gifFrames is null || _gifFrames.Count <= 1)
            {
                _gifTimer.Stop();
                return;
            }
            _gifFrameIndex = (_gifFrameIndex + 1) % _gifFrames.Count;
            var next = _gifFrames[_gifFrameIndex];
            MascotImage.Source = next.Frame;
            _gifTimer.Interval = TimeSpan.FromMilliseconds(next.DelayMs);
        };
        Loaded += MascotWindow_Loaded;
        Closing += (_, _) =>
        {
            _reminderTimer.Stop();
            _alertPoseTimer.Stop();
            _bubbleTimer.Stop();
            StopGifAnimation();
            _alertMediaPlayer?.Close();
            _chimePlayer?.Stop();
            _chimePlayer?.Dispose();
            _chimeStream?.Dispose();
            SaveMascotPosition();
        };
    }

    private void MascotWindow_Loaded(object sender, RoutedEventArgs e)
    {
        try
        {
            var data = RemmDataService.Load();
            _settings = data.Settings;
            if (_settings.PanelLayoutVersion < CurrentPanelLayoutVersion)
            {
                _settings.MascotMode = "Image";
                _settings.PanelLeft = double.NaN;
                _settings.PanelTop = double.NaN;
                _settings.PanelLayoutVersion = CurrentPanelLayoutVersion;
                _settings.RememberPanelPosition = true;
                _settings.RememberMascotPosition = true;
                data.Settings = _settings;
                RemmDataService.Save(data);
            }

            ApplySettings(_settings);
            PositionInitial();
            Show();
            CheckDeadlineReminders();
            _reminderTimer.Start();
        }
        catch (Exception ex)
        {
            Trace.TraceError($"Could not initialize REMM(!)E mascot: {ex}");
            try
            {
                var logPath = Path.Combine(RemmDataService.DataFolder, "startup-error.log");
                Directory.CreateDirectory(Path.GetDirectoryName(logPath)!);
                File.AppendAllText(logPath, $"{DateTime.Now:O} Mascot startup: {ex}{Environment.NewLine}");
            }
            catch { }
            MessageBox.Show(
                "REMM(!)E tidak dapat menyiapkan mascot." + Environment.NewLine + Environment.NewLine + ex.Message,
                "REMM(!)E",
                MessageBoxButton.OK,
                MessageBoxImage.Error);
            Close();
        }
    }

    public bool IsPanelWindowOpen => _panelWindow is not null;

    public void ApplySettings(RemmSettings settings)
    {
        _settings = settings ?? new RemmSettings();
        ConfigureMascotMode();
        ApplyBarPalette();
        Topmost = _settings.AlwaysOnTop;
        if (!_settings.InteractionBubbleEnabled)
            _interactionBubble.IsOpen = false;
        if (_settings.HoverOpenDelayMs <= 0)
            _hoverOpenTimer.Stop();

        if (_positionReady && _settings.RememberMascotPosition
            && double.IsFinite(_settings.MascotLeft) && double.IsFinite(_settings.MascotTop))
        {
            StopSlideAnimation();
            var area = GetWorkingAreaInDip();
            Left = Math.Max(area.Left, Math.Min(_settings.MascotLeft, area.Right - Width));
            Top = Math.Max(area.Top, Math.Min(_settings.MascotTop, area.Bottom - Height));
            if (_settings.AutoSnap)
                SnapToNearestSide(peek: false);
            else
                ClampPositionToWorkingArea();
        }

        if (_panelWindow is not null)
        {
            ExitPeekState("pointing", animate: false);
        }
        else if (_positionReady)
        {
            if (IsImageMode && _settings.AutoPeekDelaySeconds > 0 && !MascotSurface.IsMouseOver)
                EnterPeekState(animate: false);
            else
                ExitPeekState("idle", animate: false);
        }
        else
        {
            SetPose(_currentPose);
        }
        _panelWindow?.ApplySettings(_settings);
    }

    private static (ToolTip Tip, Border Card, TextBlock Text, Ellipse DotLarge, Ellipse DotSmall) BuildBubbleToolTip()
    {
        var text = new TextBlock
        {
            Text = "Hai! Aku REMM(!)E.",
            FontSize = 11,
            FontWeight = FontWeights.SemiBold,
            TextWrapping = TextWrapping.Wrap,
            MaxWidth = 230,
            Foreground = new SolidColorBrush(Color.FromRgb(59, 27, 42))
        };

        var sheen = new Border
        {
            CornerRadius = new CornerRadius(15),
            Margin = new Thickness(2, 2, 2, 12),
            Background = new SolidColorBrush(Color.FromArgb(62, 255, 255, 255)),
            IsHitTestVisible = false
        };

        var inner = new Grid();
        inner.Children.Add(sheen);
        var textHost = new Border { Padding = new Thickness(14, 9, 14, 9), Child = text };
        inner.Children.Add(textHost);

        var card = new Border
        {
            CornerRadius = new CornerRadius(18),
            BorderThickness = new Thickness(1.5),
            Background = new LinearGradientBrush(
                Color.FromArgb(245, 255, 245, 249),
                Color.FromArgb(245, 247, 232, 238),
                90),
            BorderBrush = new SolidColorBrush(Color.FromArgb(230, 239, 159, 186)),
            Effect = new DropShadowEffect
            {
                Color = Colors.Black,
                BlurRadius = 14,
                ShadowDepth = 4,
                Opacity = 0.22
            },
            Child = inner
        };

        var dotLarge = new Ellipse
        {
            Width = 8,
            Height = 8,
            Margin = new Thickness(0, 3, 0, 0),
            HorizontalAlignment = HorizontalAlignment.Center,
            StrokeThickness = 1.2,
            Fill = new SolidColorBrush(Color.FromArgb(245, 247, 232, 238)),
            Stroke = new SolidColorBrush(Color.FromArgb(225, 239, 159, 186)),
            Effect = new DropShadowEffect
            {
                Color = Colors.Black,
                BlurRadius = 6,
                ShadowDepth = 2,
                Opacity = 0.18
            }
        };

        var dotSmall = new Ellipse
        {
            Width = 5,
            Height = 5,
            Margin = new Thickness(0, 2, 0, 2),
            HorizontalAlignment = HorizontalAlignment.Center,
            StrokeThickness = 1.0,
            Fill = new SolidColorBrush(Color.FromArgb(245, 247, 232, 238)),
            Stroke = new SolidColorBrush(Color.FromArgb(225, 239, 159, 186))
        };

        var stack = new StackPanel
        {
            Margin = new Thickness(10, 10, 10, 4),
            HorizontalAlignment = HorizontalAlignment.Center
        };
        stack.Children.Add(card);
        stack.Children.Add(dotLarge);
        stack.Children.Add(dotSmall);

        var tip = new ToolTip
        {
            Placement = System.Windows.Controls.Primitives.PlacementMode.Top,
            VerticalOffset = -4,
            StaysOpen = true,
            Background = Brushes.Transparent,
            BorderThickness = new Thickness(0),
            Padding = new Thickness(0),
            HasDropShadow = false,
            Content = stack
        };

        return (tip, card, text, dotLarge, dotSmall);
    }

    public void RefreshPose() => SetPose(_currentPose);

    private bool IsImageMode =>
        string.Equals(_settings.MascotMode, "Image", StringComparison.OrdinalIgnoreCase);

    private double CurrentPeekOffset =>
        IsImageMode
            ? Width * (1.0 - Math.Clamp(_settings.PeekVisiblePercent, 10, 100) / 100.0)
            : 0;

    private void ConfigureMascotMode()
    {
        Width = IsImageMode ? MascotImageSize : BarWidth;
        Height = IsImageMode ? MascotImageSize : BarHeight;
        MascotImage.Visibility = IsImageMode ? Visibility.Visible : Visibility.Collapsed;
        BarVisual.Visibility = IsImageMode ? Visibility.Collapsed : Visibility.Visible;
    }

    private void ApplyBarPalette()
    {
        var background = ParseHexColor(_settings.PanelBackground, Color.FromRgb(20, 29, 38));
        var accent = ParseHexColor(_settings.PanelBorder, Color.FromRgb(38, 197, 215));
        var top = Blend(background, Colors.White, 0.12);
        var bottom = Blend(background, Colors.Black, 0.2);
        var isLight = (background.R * 0.2126 + background.G * 0.7152 + background.B * 0.0722) / 255.0 > 0.58;
        var foreground = isLight
            ? Color.FromRgb(45, 34, 42)
            : Color.FromRgb(242, 247, 250);

        BarVisual.CornerRadius = new CornerRadius(20);
        BarVisual.Background = new LinearGradientBrush(
            Color.FromArgb(244, top.R, top.G, top.B),
            Color.FromArgb(244, bottom.R, bottom.G, bottom.B),
            90);
        BarVisual.BorderBrush = new SolidColorBrush(Color.FromArgb(228, accent.R, accent.G, accent.B));
        BarVisual.Effect = new DropShadowEffect
        {
            Color = Colors.Black,
            BlurRadius = 14,
            ShadowDepth = 3,
            Opacity = 0.24
        };
        BarAccentRail.Background = new SolidColorBrush(accent);
        BarStatusDot.Fill = new SolidColorBrush(accent);
        BarMonogram.Foreground = new SolidColorBrush(foreground);
        BarDivider.Background = new SolidColorBrush(Color.FromArgb(145, accent.R, accent.G, accent.B));

        var btnTop = Blend(background, Colors.White, isLight ? 0.45 : 0.16);
        var btnBottom = Blend(background, isLight ? accent : Colors.Black, 0.18);
        ModeButton.BorderBrush = new SolidColorBrush(Color.FromArgb(225, accent.R, accent.G, accent.B));
        ModeButton.Background = new LinearGradientBrush(
            Color.FromArgb(236, btnTop.R, btnTop.G, btnTop.B),
            Color.FromArgb(236, btnBottom.R, btnBottom.G, btnBottom.B),
            90);
        ModeButton.Foreground = new SolidColorBrush(foreground);

        // Soft theme-matched speech bubble (no harsh neon glow)
        var bubbleTop = isLight ? Blend(background, Colors.White, 0.58) : Blend(background, Colors.White, 0.14);
        var bubbleBottom = isLight ? Blend(background, Colors.White, 0.16) : Blend(background, Colors.Black, 0.12);
        var bubbleBorder = isLight ? Blend(accent, Colors.White, 0.12) : Blend(accent, Colors.White, 0.22);
        var bubbleFill = new SolidColorBrush(Color.FromArgb(244, bubbleBottom.R, bubbleBottom.G, bubbleBottom.B));
        var bubbleStroke = new SolidColorBrush(Color.FromArgb(228, bubbleBorder.R, bubbleBorder.G, bubbleBorder.B));
        _bubbleCard.Background = new LinearGradientBrush(
            Color.FromArgb(246, bubbleTop.R, bubbleTop.G, bubbleTop.B),
            Color.FromArgb(244, bubbleBottom.R, bubbleBottom.G, bubbleBottom.B),
            90);
        _bubbleCard.BorderBrush = bubbleStroke;
        _bubbleText.Foreground = new SolidColorBrush(foreground);
        _bubbleDotLarge.Fill = bubbleFill;
        _bubbleDotLarge.Stroke = bubbleStroke;
        _bubbleDotSmall.Fill = bubbleFill;
        _bubbleDotSmall.Stroke = bubbleStroke;
    }

    private static Color ParseHexColor(string? value, Color fallback)
    {
        var hex = value?.Trim();
        if (hex?.StartsWith('#') == true)
            hex = hex[1..];
        if (hex?.Length != 6 || !uint.TryParse(hex, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var rgb))
            return fallback;
        return Color.FromRgb((byte)(rgb >> 16), (byte)(rgb >> 8), (byte)rgb);
    }

    private static Color Blend(Color baseColor, Color overlay, double amount)
    {
        var weight = Math.Clamp(amount, 0, 1);
        return Color.FromRgb(
            (byte)Math.Round(baseColor.R * (1 - weight) + overlay.R * weight),
            (byte)Math.Round(baseColor.G * (1 - weight) + overlay.G * weight),
            (byte)Math.Round(baseColor.B * (1 - weight) + overlay.B * weight));
    }

    private void PositionInitial()
    {
        var area = GetWorkingAreaInDip();
        if (_settings.RememberMascotPosition
            && double.IsFinite(_settings.MascotLeft)
            && double.IsFinite(_settings.MascotTop))
        {
            Left = Math.Max(area.Left, Math.Min(_settings.MascotLeft, area.Right - Width));
            Top = Math.Max(area.Top, Math.Min(_settings.MascotTop, area.Bottom - Height));
            _positionReady = true;
            if (IsImageMode && _settings.AutoPeekDelaySeconds > 0)
                EnterPeekState(animate: false);
            else
            {
                if (_settings.AutoSnap)
                    SnapToNearestSide(peek: false);
                else
                    ClampPositionToWorkingArea();
                ExitPeekState("idle", animate: false);
            }
            return;
        }

        _positionReady = true;
        Left = area.Right - Width;
        Top = area.Top + 48;
        if (IsImageMode && _settings.AutoPeekDelaySeconds > 0)
            EnterPeekState(animate: false);
        else
            ExitPeekState("idle", animate: false);
    }

    private void MascotSurface_PreviewMouseLeftButtonDown(object sender, MouseButtonEventArgs e)
    {
        if (ModeButton.IsMouseOver)
            return;

        if (e.LeftButton != MouseButtonState.Pressed)
            return;

        if (!_settings.DragEnabled)
        {
            OpenPanelWindow();
            return;
        }

        StopSlideAnimation();
        _dragStartLeft = Left;
        _dragStartTop = Top;

        if (IsImageMode)
        {
            _isPeeking = false;
            ModeButton.Visibility = Visibility.Visible;
            SetPose("idle");
        }

        try
        {
            DragMove();
        }
        catch (InvalidOperationException)
        {
        }

        var moved = Math.Abs(Left - _dragStartLeft) > 4 || Math.Abs(Top - _dragStartTop) > 4;
        if (moved)
        {
            if (IsImageMode && _settings.AutoPeekDelaySeconds > 0)
            {
                EnterPeekState(animate: true);
            }
            else
            {
                if (_settings.AutoSnap)
                    SnapToNearestSide(peek: false);
                else
                    ClampPositionToWorkingArea();
                ExitPeekState("idle", animate: false);
            }
            SaveMascotPosition();
        }
        else
        {
            OpenPanelWindow();
        }

        e.Handled = true;
    }

    private void MascotSurface_MouseEnter(object sender, MouseEventArgs e)
    {
        if (_panelWindow is not null)
            return;

        _peekTimer.Stop();
        ExitPeekState("idle", animate: true);
        if (_settings.InteractionBubbleEnabled)
            ShowInteractionBubble("Hai! Aku REMM(!)E. Ayo lanjutkan rutinitasmu!");
        if (_settings.HoverOpenDelayMs > 0)
        {
            _hoverOpenTimer.Interval = TimeSpan.FromMilliseconds(_settings.HoverOpenDelayMs);
            _hoverOpenTimer.Stop();
            _hoverOpenTimer.Start();
        }
    }

    private void MascotSurface_MouseLeave(object sender, MouseEventArgs e)
    {
        if (_panelWindow is not null)
            return;

        _hoverOpenTimer.Stop();
        _interactionBubble.IsOpen = false;
        if (MascotSurface.ContextMenu?.IsOpen == true)
            return;
        if (IsImageMode && _settings.AutoPeekDelaySeconds > 0)
        {
            _peekTimer.Interval = TimeSpan.FromSeconds(_settings.AutoPeekDelaySeconds);
            _peekTimer.Stop();
            _peekTimer.Start();
        }
    }

    public void ShowInteractionBubble(string message)
    {
        if (!_settings.InteractionBubbleEnabled || string.IsNullOrWhiteSpace(message))
            return;
        _bubbleText.Text = message;
        _interactionBubble.IsOpen = false;
        _interactionBubble.IsOpen = true;
        _bubbleTimer.Interval = TimeSpan.FromMilliseconds(Math.Clamp(_settings.CloseTransitionMs == 0 ? 2600 : _settings.CloseTransitionMs * 3, 1200, 6000));
        _bubbleTimer.Stop();
        _bubbleTimer.Start();
    }

    private void ShowReminderBubble(string message)
    {
        if (string.IsNullOrWhiteSpace(message))
            return;
        _bubbleText.Text = message;
        _interactionBubble.IsOpen = false;
        _interactionBubble.IsOpen = true;
        _bubbleTimer.Interval = TimeSpan.FromSeconds(8);
        _bubbleTimer.Stop();
        _bubbleTimer.Start();
    }

    private void CheckDeadlineReminders()
    {
        try
        {
            var data = RemmDataService.Load();
            var s = data.Settings;
            if (!s.NotificationsEnabled)
                return;

            var lead = TimeSpan.FromMinutes(Math.Clamp(s.NotificationLeadMinutes, 0, 4320));
            var now = DateTime.Now;
            var activeKeys = new HashSet<string>(StringComparer.Ordinal);
            var dueMessages = new List<string>();

            foreach (var task in data.Tasks)
            {
                if (task.Completed || !task.Deadline.HasValue)
                    continue;
                var key = $"task:{task.Id}:{task.Deadline.Value.Ticks}";
                activeKeys.Add(key);
                var remaining = task.Deadline.Value - now;
                if (remaining >= TimeSpan.FromMinutes(-1) && remaining <= lead
                    && _sentReminders.Add(key))
                {
                    dueMessages.Add($"Tenggat tugas: {task.Title} ({task.Deadline.Value:HH:mm})");
                }
            }

            foreach (var schedule in data.Schedules)
            {
                if (schedule.Completed)
                    continue;
                var key = $"schedule:{schedule.Id}:{schedule.DateTime.Ticks}";
                activeKeys.Add(key);
                var remaining = schedule.DateTime - now;
                if (remaining >= TimeSpan.FromMinutes(-1) && remaining <= lead
                    && _sentReminders.Add(key))
                {
                    dueMessages.Add($"Jadwal segera: {schedule.Title} ({schedule.DateTime:HH:mm})");
                }
            }

            _sentReminders.RemoveWhere(key => !activeKeys.Contains(key));

            if (dueMessages.Count == 0)
                return;

            if (IsImageMode && _panelWindow is null)
                ExitPeekState("alert", animate: true);
            else
                SetPose("alert");
            _alertPoseTimer.Stop();
            _alertPoseTimer.Start();

            var text = string.Join(Environment.NewLine, dueMessages.Count > 2 ? dueMessages.GetRange(0, 2) : dueMessages);
            if (dueMessages.Count > 2)
                text += $" (+{dueMessages.Count - 2} lainnya)";
            ShowReminderBubble(text);
            PlayReminderSound(s);
        }
        catch (Exception ex)
        {
            Trace.TraceError($"Could not check REMM(!)E deadline reminders: {ex}");
        }
    }

    private void PlayReminderSound(RemmSettings s)
    {
        if (s.NotificationMuted || !s.NotificationSoundEnabled || s.NotificationVolume <= 0)
            return;

        try
        {
            if (string.Equals(s.NotificationSoundType, "custom", StringComparison.OrdinalIgnoreCase)
                && !string.IsNullOrWhiteSpace(s.NotificationCustomAudioFile))
            {
                var audioPath = Path.Combine(RemmDataService.AudioFolder, Path.GetFileName(s.NotificationCustomAudioFile));
                if (File.Exists(audioPath))
                {
                    _alertMediaPlayer ??= new MediaPlayer();
                    _alertMediaPlayer.Stop();
                    _alertMediaPlayer.Open(new Uri(audioPath, UriKind.Absolute));
                    _alertMediaPlayer.Volume = Math.Clamp(s.NotificationVolume, 0, 100) / 100.0;
                    _alertMediaPlayer.Play();
                    return;
                }
            }

            PlaySoftChime(Math.Clamp(s.NotificationVolume, 0, 100) / 100.0);
        }
        catch (Exception ex)
        {
            Trace.TraceError($"Could not play REMM(!)E reminder sound: {ex}");
        }
    }

    private void PlaySoftChime(double volume)
    {
        try
        {
            const int sampleRate = 44100;
            const int totalSamples = (int)(sampleRate * 0.36);
            var pcmBytes = new byte[totalSamples * 2];
            var amplitude = Math.Clamp(volume, 0, 1) * 0.22 * short.MaxValue;

            for (var i = 0; i < totalSamples; i++)
            {
                var t = i / (double)sampleRate;
                double freq;
                double localT;
                double noteDuration;
                if (t < 0.16)
                {
                    freq = 660.0;
                    localT = t;
                    noteDuration = 0.16;
                }
                else
                {
                    freq = 880.0;
                    localT = t - 0.16;
                    noteDuration = 0.20;
                }

                var attack = Math.Min(1.0, localT / 0.015);
                var release = Math.Max(0.0, 1.0 - localT / noteDuration);
                var envelope = attack * release * release;
                var sample = (short)Math.Clamp(Math.Sin(2.0 * Math.PI * freq * t) * amplitude * envelope, short.MinValue, short.MaxValue);
                pcmBytes[i * 2] = (byte)(sample & 0xFF);
                pcmBytes[i * 2 + 1] = (byte)((sample >> 8) & 0xFF);
            }

            var wavStream = new MemoryStream(44 + pcmBytes.Length);
            using (var bw = new BinaryWriter(wavStream, System.Text.Encoding.ASCII, leaveOpen: true))
            {
                bw.Write(System.Text.Encoding.ASCII.GetBytes("RIFF"));
                bw.Write(36 + pcmBytes.Length);
                bw.Write(System.Text.Encoding.ASCII.GetBytes("WAVE"));
                bw.Write(System.Text.Encoding.ASCII.GetBytes("fmt "));
                bw.Write(16);
                bw.Write((short)1);
                bw.Write((short)1);
                bw.Write(sampleRate);
                bw.Write(sampleRate * 2);
                bw.Write((short)2);
                bw.Write((short)16);
                bw.Write(System.Text.Encoding.ASCII.GetBytes("data"));
                bw.Write(pcmBytes.Length);
                bw.Write(pcmBytes);
            }
            wavStream.Position = 0;

            _chimePlayer?.Stop();
            _chimePlayer?.Dispose();
            _chimeStream?.Dispose();
            _chimeStream = wavStream;
            _chimePlayer = new SoundPlayer(_chimeStream);
            _chimePlayer.Play();
        }
        catch (Exception ex)
        {
            Trace.TraceError($"Could not play soft chime: {ex}");
        }
    }

    private void ModeButton_Click(object sender, RoutedEventArgs e) => ToggleMascotMode();

    private void ContextOpenPanel_Click(object sender, RoutedEventArgs e) => OpenPanelWindow();

    private void ContextOpenSettings_Click(object sender, RoutedEventArgs e) => OpenPanelWindow(openSettings: true);

    private void ContextExit_Click(object sender, RoutedEventArgs e)
    {
        if (MessageBox.Show("Keluar dari REMM(!)E?", "Keluar", MessageBoxButton.YesNo, MessageBoxImage.Question) == MessageBoxResult.Yes)
            Application.Current.Shutdown();
    }

    public void ActivateFromExternalLaunch()
    {
        if (!IsVisible)
            Show();
        Activate();
        OpenPanelWindow();
    }

    private void StopSlideAnimation()
    {
        var currentLeft = Left;
        BeginAnimation(LeftProperty, null);
        if (double.IsFinite(currentLeft))
            Left = currentLeft;
    }

    private void AnimateLeftTo(double targetLeft, bool animate)
    {
        StopSlideAnimation();
        if (!animate || !double.IsFinite(Left) || Math.Abs(Left - targetLeft) < 1)
        {
            Left = targetLeft;
            return;
        }

        var animation = new DoubleAnimation(Left, targetLeft, TimeSpan.FromMilliseconds(220))
        {
            EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut }
        };
        animation.Completed += (_, _) =>
        {
            BeginAnimation(LeftProperty, null);
            Left = targetLeft;
        };
        BeginAnimation(LeftProperty, animation);
    }

    private void EnterPeekState(bool animate)
    {
        if (!IsImageMode)
            return;

        _peekTimer.Stop();
        _interactionBubble.IsOpen = false;
        _isPeeking = true;
        ModeButton.Visibility = Visibility.Collapsed;

        var area = GetWorkingAreaInDip();
        Top = Math.Max(area.Top, Math.Min(Top, area.Bottom - Height));
        var onRight = Left + Width / 2.0 >= area.Left + area.Width / 2.0;
        var targetLeft = onRight ? area.Right - Width + CurrentPeekOffset : area.Left - CurrentPeekOffset;
        AnimateLeftTo(targetLeft, animate);
        SetPose("peek");
    }

    private void ExitPeekState(string pose, bool animate)
    {
        var wasPeeking = _isPeeking;
        _isPeeking = false;
        ModeButton.Visibility = Visibility.Visible;

        if (IsImageMode)
        {
            var area = GetWorkingAreaInDip();
            Top = Math.Max(area.Top, Math.Min(Top, area.Bottom - Height));
            if (wasPeeking || _settings.AutoSnap || Left < area.Left || Left > area.Right - Width)
            {
                var onRight = Left + Width / 2.0 >= area.Left + area.Width / 2.0;
                var targetLeft = onRight ? area.Right - Width : area.Left;
                AnimateLeftTo(targetLeft, animate);
            }
        }

        SetPose(pose);
    }

    private void ClampPositionToWorkingArea()
    {
        StopSlideAnimation();
        var area = GetWorkingAreaInDip();
        Left = Math.Max(area.Left, Math.Min(Left, area.Right - Width));
        Top = Math.Max(area.Top, Math.Min(Top, area.Bottom - Height));
    }

    private void SnapToNearestSide(bool peek = true)
    {
        StopSlideAnimation();
        var area = GetWorkingAreaInDip();
        Top = Math.Max(area.Top, Math.Min(Top, area.Bottom - Height));
        var center = Left + Width / 2.0;
        var onRight = Math.Abs(center - area.Right) < Math.Abs(center - area.Left);
        var offset = peek ? CurrentPeekOffset : 0;
        Left = onRight ? area.Right - Width + offset : area.Left - offset;
    }

    private void ToggleMascotMode()
    {
        StopSlideAnimation();
        var data = RemmDataService.Load();
        _settings = data.Settings;
        _settings.MascotMode = IsImageMode ? "Bar" : "Image";
        _settings.PeekVisiblePercent = Math.Clamp(_settings.PeekVisiblePercent, 10, 100);
        ConfigureMascotMode();
        var area = GetWorkingAreaInDip();
        Top = Math.Max(area.Top, Math.Min(Top, area.Bottom - Height));
        data.Settings = _settings;
        RemmDataService.Save(data);

        if (!IsImageMode)
        {
            _isPeeking = false;
            ModeButton.Visibility = Visibility.Visible;
            if (_settings.AutoSnap)
                SnapToNearestSide(peek: false);
            else
                ClampPositionToWorkingArea();
            SetPose(_panelWindow is not null ? "pointing" : "idle");
        }
        else if (_panelWindow is not null)
        {
            ExitPeekState("pointing", animate: false);
        }
        else if (_settings.AutoPeekDelaySeconds > 0)
        {
            EnterPeekState(animate: false);
        }
        else
        {
            ExitPeekState("idle", animate: false);
        }

        SaveMascotPosition();
        _panelWindow?.RefreshSnapshotFromHost();
    }

    private void StopGifAnimation()
    {
        _gifTimer.Stop();
        _gifFrames = null;
        _gifFrameIndex = 0;
    }

    private void SetPose(string pose)
    {
        _currentPose = pose;
        StopGifAnimation();
        var uri = GetPoseUri(pose);
        try
        {
            BitmapSource? initialSource = null;
            if (uri.IsFile && string.Equals(Path.GetExtension(uri.LocalPath), ".gif", StringComparison.OrdinalIgnoreCase))
            {
                var frames = TryLoadAnimatedGif(uri.LocalPath);
                if (frames is not null && frames.Count > 1)
                {
                    _gifFrames = frames;
                    _gifFrameIndex = 0;
                    initialSource = frames[0].Frame;
                    _gifTimer.Interval = TimeSpan.FromMilliseconds(frames[0].DelayMs);
                    _gifTimer.Start();
                }
            }

            if (initialSource is null)
            {
                var image = new BitmapImage();
                image.BeginInit();
                image.CacheOption = BitmapCacheOption.OnLoad;
                if (uri.IsFile)
                {
                    using var stream = new MemoryStream(File.ReadAllBytes(uri.LocalPath));
                    image.StreamSource = stream;
                    image.EndInit();
                }
                else
                {
                    image.UriSource = uri;
                    image.EndInit();
                }
                image.Freeze();
                initialSource = image;
            }

            MascotImage.Source = initialSource;

            var transform = new TransformGroup();
            if (pose == "idle")
                transform.Children.Add(new ScaleTransform(1.07, 1.07));
            else if (pose == "pointing")
            {
                transform.Children.Add(new ScaleTransform(1.09, 1.09));
                transform.Children.Add(new TranslateTransform(0, -3));
            }
            else if (pose == "alert")
                transform.Children.Add(new ScaleTransform(1.10, 1.10));
            MascotImage.RenderTransform = transform;
        }
        catch (Exception ex)
        {
            Trace.TraceError($"Could not load REMM(!)E mascot pose '{pose}': {ex}");
        }
    }

    private static List<(BitmapSource Frame, int DelayMs)>? TryLoadAnimatedGif(string filePath)
    {
        var bytes = File.ReadAllBytes(filePath);
        using var stream = new MemoryStream(bytes);
        var decoder = new GifBitmapDecoder(stream, BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad);
        if (decoder.Frames.Count <= 1)
            return null;

        var globalMeta = decoder.Metadata as BitmapMetadata;
        var canvasWidth = ReadMetadataInt(globalMeta, "/logscrdesc/Width", decoder.Frames[0].PixelWidth);
        var canvasHeight = ReadMetadataInt(globalMeta, "/logscrdesc/Height", decoder.Frames[0].PixelHeight);
        if (canvasWidth <= 0) canvasWidth = decoder.Frames[0].PixelWidth;
        if (canvasHeight <= 0) canvasHeight = decoder.Frames[0].PixelHeight;

        var frames = new List<(BitmapSource Frame, int DelayMs)>(decoder.Frames.Count);
        BitmapSource? accumulated = null;

        foreach (var rawFrame in decoder.Frames)
        {
            var meta = rawFrame.Metadata as BitmapMetadata;
            var left = ReadMetadataInt(meta, "/imgdesc/Left", 0);
            var top = ReadMetadataInt(meta, "/imgdesc/Top", 0);
            var width = ReadMetadataInt(meta, "/imgdesc/Width", rawFrame.PixelWidth);
            var height = ReadMetadataInt(meta, "/imgdesc/Height", rawFrame.PixelHeight);
            if (width <= 0) width = rawFrame.PixelWidth;
            if (height <= 0) height = rawFrame.PixelHeight;

            var delayCs = ReadMetadataInt(meta, "/grctlext/Delay", 10);
            var delayMs = delayCs <= 1 ? 100 : Math.Max(20, delayCs * 10);
            var disposal = ReadMetadataInt(meta, "/grctlext/Disposal", 0);

            var visual = new DrawingVisual();
            using (var dc = visual.RenderOpen())
            {
                if (accumulated is not null)
                    dc.DrawImage(accumulated, new Rect(0, 0, canvasWidth, canvasHeight));
                dc.DrawImage(rawFrame, new Rect(left, top, width, height));
            }

            var rendered = new RenderTargetBitmap(canvasWidth, canvasHeight, 96, 96, PixelFormats.Pbgra32);
            rendered.Render(visual);
            rendered.Freeze();
            frames.Add((rendered, delayMs));

            if (disposal == 2)
            {
                if (left == 0 && top == 0 && width >= canvasWidth && height >= canvasHeight)
                {
                    accumulated = null;
                }
                else
                {
                    var cleared = new DrawingVisual();
                    using (var dc = cleared.RenderOpen())
                    {
                        var full = new RectangleGeometry(new Rect(0, 0, canvasWidth, canvasHeight));
                        var hole = new RectangleGeometry(new Rect(left, top, width, height));
                        dc.PushClip(new CombinedGeometry(GeometryCombineMode.Exclude, full, hole));
                        dc.DrawImage(rendered, new Rect(0, 0, canvasWidth, canvasHeight));
                        dc.Pop();
                    }
                    var clearedBitmap = new RenderTargetBitmap(canvasWidth, canvasHeight, 96, 96, PixelFormats.Pbgra32);
                    clearedBitmap.Render(cleared);
                    clearedBitmap.Freeze();
                    accumulated = clearedBitmap;
                }
            }
            else if (disposal == 3)
            {
                // Restore to previous canvas snapshot (keep accumulated unchanged).
            }
            else
            {
                accumulated = rendered;
            }
        }

        return frames;
    }

    private static int ReadMetadataInt(BitmapMetadata? metadata, string query, int fallback)
    {
        if (metadata is null)
            return fallback;
        try
        {
            if (metadata.ContainsQuery(query))
            {
                var value = metadata.GetQuery(query);
                if (value is not null)
                    return Convert.ToInt32(value, CultureInfo.InvariantCulture);
            }
        }
        catch { }
        return fallback;
    }

    private Uri GetPoseUri(string pose)
    {
        var path = pose switch
        {
            "idle" => _settings.IdleImagePath,
            "peek" => _settings.PeekImagePath,
            "pointing" => _settings.PointingImagePath,
            "alert" => _settings.AlertImagePath,
            _ => ""
        };

        if (string.IsNullOrWhiteSpace(path) || !File.Exists(path))
            return new Uri("pack://application:,,,/Assets/mascot.png", UriKind.Absolute);

        var poseFolder = Path.GetFullPath(RemmDataService.PosesFolder);
        var fullPath = Path.GetFullPath(path);
        if (!string.Equals(Path.GetDirectoryName(fullPath), poseFolder, StringComparison.OrdinalIgnoreCase))
            return new Uri("pack://application:,,,/Assets/mascot.png", UriKind.Absolute);
        return new Uri(fullPath, UriKind.Absolute);
    }

    private void OpenPanelWindow(bool openSettings = false)
    {
        _peekTimer.Stop();
        _interactionBubble.IsOpen = false;
        ExitPeekState("pointing", animate: true);
        if (_panelWindow is not null)
        {
            _panelWindow.Show();
            _panelWindow.Activate();
            if (openSettings)
                _panelWindow.RequestOpenSettings();
            return;
        }

        var panel = new PanelWindow(this);
        _panelWindow = panel;
        panel.Closed += (_, _) =>
        {
            _panelWindow = null;
            _peekTimer.Stop();
            Dispatcher.BeginInvoke(DispatcherPriority.Background, () =>
            {
                if (_panelWindow is not null)
                    return;
                if (IsImageMode && _settings.AutoPeekDelaySeconds > 0)
                {
                    if (!MascotSurface.IsMouseOver)
                        EnterPeekState(animate: true);
                    else
                        ExitPeekState("idle", animate: false);
                }
                else
                {
                    ExitPeekState("idle", animate: true);
                }
            });
        };
        if (openSettings)
            panel.RequestOpenSettings();
        panel.Show();
        panel.Activate();
    }

    private void SaveMascotPosition()
    {
        if (!_positionReady || !_settings.RememberMascotPosition || !double.IsFinite(Left) || !double.IsFinite(Top))
            return;

        try
        {
            var area = GetWorkingAreaInDip();
            var clampedLeft = Math.Max(area.Left, Math.Min(Left, area.Right - Width));
            var clampedTop = Math.Max(area.Top, Math.Min(Top, area.Bottom - Height));
            var data = RemmDataService.Load();
            data.Settings.MascotLeft = clampedLeft;
            data.Settings.MascotTop = clampedTop;
            data.Settings.RememberMascotPosition = true;
            RemmDataService.Save(data);
            _settings = data.Settings;
        }
        catch (Exception ex)
        {
            Trace.TraceError($"Could not save REMM(!)E mascot position: {ex}");
        }
    }

    public Rect GetWorkingAreaInDip()
    {
        var handle = new WindowInteropHelper(this).Handle;
        var monitor = MonitorFromWindow(handle, MonitorDefaultToNearest);
        var info = new MonitorInfo { Size = Marshal.SizeOf<MonitorInfo>() };
        if (monitor == IntPtr.Zero || !GetMonitorInfo(monitor, ref info))
            return SystemParameters.WorkArea;

        var transform = PresentationSource.FromVisual(this)?.CompositionTarget?.TransformToDevice;
        var scaleX = transform?.M11 ?? 1.0;
        var scaleY = transform?.M22 ?? 1.0;
        return new Rect(
            info.Work.Left / scaleX,
            info.Work.Top / scaleY,
            (info.Work.Right - info.Work.Left) / scaleX,
            (info.Work.Bottom - info.Work.Top) / scaleY);
    }

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint flags);

    [DllImport("user32.dll", CharSet = CharSet.Auto)]
    private static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo monitorInfo);

    [StructLayout(LayoutKind.Sequential)]
    private struct MonitorInfo
    {
        public int Size;
        public NativeRect Monitor;
        public NativeRect Work;
        public uint Flags;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct NativeRect
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }
}
