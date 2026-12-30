using System;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Windows;
using System.Windows.Threading;
using Microsoft.Win32;
using RemmI.Data;
using RemmI.Models;
using CoreWebView2WebMessageReceivedEventArgs = Microsoft.Web.WebView2.Core.CoreWebView2WebMessageReceivedEventArgs;

namespace RemmI;

public partial class PanelWindow : Window
{
    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ReleaseCapture();

    [DllImport("user32.dll")]
    private static extern IntPtr SendMessage(IntPtr hWnd, int Msg, IntPtr wParam, IntPtr lParam);

    private const int WM_NCLBUTTONDOWN = 0xA1;
    private const int HTCAPTION = 0x2;

    private static readonly string[] AllowedThemes =
    {
        "Soft Sakura Pink",
        "Cyberpunk Neon",
        "Clean Milk White",
        "Minimal Obsidian",
        "Emerald Forest"
    };
    private static readonly JsonSerializerOptions WebJsonOptions = new()
    {
        NumberHandling = JsonNumberHandling.AllowNamedFloatingPointLiterals
    };

    private readonly IMascotHost _mascot;
    private readonly DispatcherTimer _savePositionTimer;
    private RemmData _data;
    private bool _restoringPosition;
    private bool _positionReady;
    private bool _pendingOpenSettings;
    private string _lastAppliedMode = "";
    private string _searchQuery = "";
    private string _taskPriorityFilter = "Semua";

    public PanelWindow(IMascotHost mascot)
    {
        InitializeComponent();
        _mascot = mascot;
        _data = RemmDataService.Load();
        _savePositionTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(300) };
        _savePositionTimer.Tick += (_, _) =>
        {
            _savePositionTimer.Stop();
            SavePanelPosition();
        };
        Loaded += PanelWindow_Loaded;
        LocationChanged += (_, _) =>
        {
            if (!_restoringPosition && _positionReady)
            {
                _savePositionTimer.Stop();
                _savePositionTimer.Start();
            }
        };
        Closing += (_, _) =>
        {
            _savePositionTimer.Stop();
            SavePanelPosition();
        };
    }

    private async void PanelWindow_Loaded(object sender, RoutedEventArgs e)
    {
        try
        {
            _data = RemmDataService.Load();
            ApplySettings(_data.Settings);
            _restoringPosition = true;
            RestoreOrPosition();
            _restoringPosition = false;
            _positionReady = true;
            await WebViewHostService.InitializeAsync(Browser, "panel", OnBrowserMessage);
            SavePanelPosition();
        }
        catch (Exception ex)
        {
            _restoringPosition = false;
            System.Diagnostics.Trace.TraceError($"Could not initialize REMM(!)E panel WebView: {ex}");
            try
            {
                var logPath = Path.Combine(RemmDataService.DataFolder, "startup-error.log");
                Directory.CreateDirectory(Path.GetDirectoryName(logPath)!);
                File.AppendAllText(logPath, $"{DateTime.Now:O} Panel startup: {ex}{Environment.NewLine}");
            }
            catch { }
            MessageBox.Show(
                $"REMM(!)E tidak dapat menyiapkan panel.\n\n{ex.Message}\n\nPastikan WebView2 Runtime terpasang dan folder WebUI tersedia.",
                "REMM(!)E",
                MessageBoxButton.OK,
                MessageBoxImage.Error);
            Close();
        }
    }

    public void RefreshSnapshotFromHost() => SendSnapshot();

    public void RequestOpenSettings()
    {
        if (Browser.CoreWebView2 is not null)
            Browser.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new { type = "settings.open" }));
        else
            _pendingOpenSettings = true;
    }

    private static bool IsBarMode(RemmSettings settings) =>
        string.Equals(settings.MascotMode, "Bar", StringComparison.OrdinalIgnoreCase);

    public void ApplySettings(RemmSettings settings)
    {
        if (settings is null)
            return;
        // Opacity is applied to HTML panel surfaces so text and hit-testing stay intact.
        Opacity = 1.0;
        Topmost = settings.AlwaysOnTop;
        var mode = IsBarMode(settings) ? "Bar" : "Image";
        var modeChanged = !string.IsNullOrEmpty(_lastAppliedMode) && !string.Equals(_lastAppliedMode, mode, StringComparison.Ordinal);
        _lastAppliedMode = mode;

        var area = _mascot.GetWorkingAreaInDip();
        AdjustLayoutForMode(area, settings);

        if (_positionReady)
        {
            if (modeChanged)
            {
                _restoringPosition = true;
                if (IsBarMode(settings))
                    PositionForBarFlyout(area);
                else if (settings.RememberPanelPosition && double.IsFinite(settings.PanelLeft) && double.IsFinite(settings.PanelTop))
                {
                    Left = Math.Max(area.Left, Math.Min(settings.PanelLeft, area.Right - Width));
                    Top = Math.Max(area.Top, Math.Min(settings.PanelTop, area.Bottom - Height));
                }
                else
                    PositionNearMascot(area);
                _restoringPosition = false;
                SavePanelPosition();
            }
            else if (settings.RememberPanelPosition && double.IsFinite(settings.PanelLeft) && double.IsFinite(settings.PanelTop))
            {
                Left = Math.Max(area.Left, Math.Min(settings.PanelLeft, area.Right - Width));
                Top = Math.Max(area.Top, Math.Min(settings.PanelTop, area.Bottom - Height));
            }
        }
    }

    private void AdjustLayoutForMode(Rect area, RemmSettings settings)
    {
        if (IsBarMode(settings))
        {
            Width = Math.Min(356, Math.Max(MinWidth, area.Width - 24));
            Height = Math.Max(MinHeight, Math.Min(760, Math.Floor(area.Height - 24)));
        }
        else
        {
            Width = 320;
            Height = Math.Max(MinHeight, Math.Min(640, Math.Floor(area.Height - 16)));
        }
    }

    private void PositionForBarFlyout(Rect area)
    {
        var barOnRight = _mascot.Left + _mascot.Width / 2 >= area.Left + area.Width / 2;
        var x = barOnRight
            ? Math.Max(area.Left + 8, _mascot.Left - Width - 10)
            : Math.Min(area.Right - Width - 8, _mascot.Left + _mascot.Width + 10);
        var y = Math.Max(area.Top + 12, area.Bottom - Height - 12);
        Left = Math.Max(area.Left, Math.Min(x, area.Right - Width));
        Top = Math.Max(area.Top, Math.Min(y, area.Bottom - Height));
    }

    private void RestoreOrPosition()
    {
        var area = _mascot.GetWorkingAreaInDip();
        AdjustLayoutForMode(area, _data.Settings);
        if (IsBarMode(_data.Settings)
            && (!_data.Settings.RememberPanelPosition
                || !double.IsFinite(_data.Settings.PanelLeft)
                || !double.IsFinite(_data.Settings.PanelTop)))
        {
            PositionForBarFlyout(area);
            return;
        }
        if (_data.Settings.RememberPanelPosition
            && double.IsFinite(_data.Settings.PanelLeft)
            && double.IsFinite(_data.Settings.PanelTop))
        {
            Left = Math.Max(area.Left, Math.Min(_data.Settings.PanelLeft, area.Right - Width));
            Top = Math.Max(area.Top, Math.Min(_data.Settings.PanelTop, area.Bottom - Height));
            return;
        }
        if (IsBarMode(_data.Settings))
            PositionForBarFlyout(area);
        else
            PositionNearMascot(area);
    }

    private void PositionNearMascot(System.Windows.Rect area)
    {
        var mascotLeft = _mascot.Left;
        var mascotRight = _mascot.Left + _mascot.Width;
        var center = mascotLeft + _mascot.Width / 2;
        var placeLeft = center >= area.Left + area.Width / 2;
        const double gap = 24;
        var x = placeLeft ? mascotLeft - Width - gap : mascotRight + gap;
        var y = _mascot.Top + 20;
        Left = Math.Max(area.Left, Math.Min(x, area.Right - Width));
        Top = Math.Max(area.Top, Math.Min(y, area.Bottom - Height));
    }

    private void SavePanelPosition()
    {
        if (!_positionReady || !double.IsFinite(Left) || !double.IsFinite(Top))
            return;
        try
        {
            var data = RemmDataService.Load();
            if (!data.Settings.RememberPanelPosition)
                return;
            data.Settings.PanelLeft = Left;
            data.Settings.PanelTop = Top;
            RemmDataService.Save(data);
            _data.Settings = data.Settings;
        }
        catch (Exception ex)
        {
            System.Diagnostics.Trace.TraceError($"Could not save REMM(!)E panel position: {ex}");
        }
    }

    private void OnBrowserMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!WebViewHostService.IsTrustedSource(e.Source))
            return;

        try
        {
            using var message = JsonDocument.Parse(e.WebMessageAsJson);
            if (!message.RootElement.TryGetProperty("type", out var typeElement))
                return;
            var root = message.RootElement;
            switch (typeElement.GetString())
            {
                case "panel.ready":
                    SendSnapshot();
                    if (_pendingOpenSettings)
                    {
                        _pendingOpenSettings = false;
                        Browser.CoreWebView2?.PostWebMessageAsJson(JsonSerializer.Serialize(new { type = "settings.open" }));
                    }
                    break;
                case "panel.close":
                    Close();
                    break;
                case "panel.drag.start":
                    ReleaseCapture();
                    SendMessage(new System.Windows.Interop.WindowInteropHelper(this).Handle, WM_NCLBUTTONDOWN, (IntPtr)HTCAPTION, IntPtr.Zero);
                    _savePositionTimer.Stop();
                    SavePanelPosition();
                    break;
                case "panel.drag.move":
                case "panel.drag.end":
                    break;
                case "search.update":
                    UpdateSearch(root);
                    break;
                case "task.create":
                    CreateOrUpdateTask(root, false);
                    break;
                case "task.update":
                    CreateOrUpdateTask(root, true);
                    break;
                case "task.toggle":
                    ToggleTask(root);
                    break;
                case "task.delete":
                    DeleteTask(root);
                    break;
                case "routine.create":
                    CreateOrUpdateRoutine(root, false);
                    break;
                case "routine.update":
                    CreateOrUpdateRoutine(root, true);
                    break;
                case "routine.delete":
                    DeleteRoutine(root);
                    break;
                case "routine.day.save":
                    SaveRoutineDay(root);
                    break;
                case "schedule.create":
                    CreateOrUpdateSchedule(root, false);
                    break;
                case "schedule.update":
                    CreateOrUpdateSchedule(root, true);
                    break;
                case "schedule.delete":
                    DeleteSchedule(root);
                    break;
                case "schedule.toggle":
                    ToggleSchedule(root);
                    break;
                case "settings.save":
                    SaveSettings(root);
                    break;
                case "notification.audio.upload":
                    SaveNotificationAudio(root);
                    break;
                case "mascot.bubble.test":
                    _mascot.ShowInteractionBubble("Gelembung interaksi berhasil ditampilkan!");
                    SendToast("Maskot menampilkan gelembung uji.", "success");
                    break;
                case "mascot.pose.upload":
                    SaveMascotPose(root);
                    break;
                case "backup.export":
                    ExportBackup();
                    break;
                case "backup.import":
                    ImportBackup();
                    break;
                case "app.exit":
                    ExitApplication();
                    break;
            }
        }
        catch (Exception ex)
        {
            System.Diagnostics.Trace.TraceError($"REMM(!)E panel action failed: {ex}");
            SendToast(ex.Message, "error");
        }
    }

    private void CreateOrUpdateTask(JsonElement root, bool update)
    {
        var title = RequiredText(root, "title", "Nama tugas");
        var notes = LimitedText(root, "notes", 1000);
        var priority = GetString(root, "priority");
        if (priority is not ("Tinggi" or "Sedang" or "Rendah"))
            priority = "Sedang";
        DateTime? deadline = null;
        var deadlineText = GetString(root, "deadline");
        if (!string.IsNullOrWhiteSpace(deadlineText))
        {
            if (!DateTime.TryParse(deadlineText, CultureInfo.InvariantCulture, DateTimeStyles.AssumeLocal, out var parsed))
                throw new InvalidOperationException("Tanggal tenggat tugas tidak valid.");
            deadline = parsed;
        }

        if (update)
        {
            var task = _data.Tasks.FirstOrDefault(item => item.Id == GetString(root, "id"))
                ?? throw new InvalidOperationException("Tugas yang akan diubah tidak ditemukan.");
            task.Title = title;
            task.Notes = notes;
            task.Priority = priority;
            task.Deadline = deadline;
            task.UpdatedAt = DateTime.Now;
        }
        else
        {
            var now = DateTime.Now;
            _data.Tasks.Add(new RemmTask { Title = title, Notes = notes, Priority = priority, Deadline = deadline, CreatedAt = now, UpdatedAt = now });
        }
        PersistContentChanges();
        SendSnapshot();
        SendToast(update ? "Tugas diperbarui." : "Tugas ditambahkan.", "success");
    }

    private void ToggleTask(JsonElement root)
    {
        var task = _data.Tasks.FirstOrDefault(item => item.Id == GetString(root, "id"))
            ?? throw new InvalidOperationException("Tugas tidak ditemukan.");
        task.Completed = root.TryGetProperty("completed", out var completed) && completed.ValueKind == JsonValueKind.True;
        task.UpdatedAt = DateTime.Now;
        PersistContentChanges();
        SendSnapshot();
    }

    private void DeleteTask(JsonElement root)
    {
        var removed = _data.Tasks.RemoveAll(item => item.Id == GetString(root, "id"));
        if (removed == 0)
            throw new InvalidOperationException("Tugas tidak ditemukan.");
        PersistContentChanges();
        SendSnapshot();
        SendToast("Tugas dihapus.", "success");
    }

    private void CreateOrUpdateRoutine(JsonElement root, bool update)
    {
        var title = RequiredText(root, "title", "Nama rutinitas");
        var notes = LimitedText(root, "notes", 1000);
        var schedule = LimitedText(root, "schedule", 120);
        var isActive = GetBoolean(root, "isActive", true);
        if (update)
        {
            var routine = _data.Routines.FirstOrDefault(item => item.Id == GetString(root, "id"))
                ?? throw new InvalidOperationException("Rutinitas yang akan diubah tidak ditemukan.");
            routine.Title = title;
            routine.Notes = notes;
            routine.Schedule = schedule;
            routine.IsActive = isActive;
        }
        else
        {
            _data.Routines.Add(new RemmRoutine { Title = title, Notes = notes, Schedule = schedule, IsActive = isActive, CreatedDate = DateTime.Today });
        }
        PersistContentChanges();
        SendSnapshot();
        SendToast(update ? "Rutinitas diperbarui." : "Rutinitas ditambahkan.", "success");
    }

    private void DeleteRoutine(JsonElement root)
    {
        var removed = _data.Routines.RemoveAll(item => item.Id == GetString(root, "id"));
        if (removed == 0)
            throw new InvalidOperationException("Rutinitas tidak ditemukan.");
        PersistContentChanges();
        SendSnapshot();
        SendToast("Rutinitas dihapus.", "success");
    }

    private void SaveRoutineDay(JsonElement root)
    {
        var routine = _data.Routines.FirstOrDefault(item => item.Id == GetString(root, "id"))
            ?? throw new InvalidOperationException("Rutinitas tidak ditemukan.");
        var dateText = GetString(root, "date");
        if (!DateTime.TryParseExact(dateText, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date))
            throw new InvalidOperationException("Tanggal rutinitas tidak valid.");

        routine.Entries ??= new();
        var completed = GetBoolean(root, "completed", false);
        var notes = LimitedText(root, "notes", 1000);
        var entry = routine.Entries.FirstOrDefault(item => item.Date.Date == date.Date);
        if (entry is null && (completed || !string.IsNullOrWhiteSpace(notes)))
        {
            entry = new RemmRoutineLog { Date = date.Date };
            routine.Entries.Add(entry);
        }

        if (entry is not null)
        {
            entry.Completed = completed;
            entry.Notes = notes;
            if (!entry.Completed && string.IsNullOrWhiteSpace(entry.Notes))
                routine.Entries.Remove(entry);
        }

        PersistContentChanges();
        SendSnapshot();
        var toast = completed
            ? "Rutinitas ditandai selesai untuk tanggal ini."
            : string.IsNullOrWhiteSpace(notes) ? "Tanda rutinitas dibatalkan." : "Catatan rutinitas disimpan.";
        SendToast(toast, "success");
    }

    private void CreateOrUpdateSchedule(JsonElement root, bool update)
    {
        var title = RequiredText(root, "title", "Nama jadwal");
        var dateText = GetString(root, "dateTime");
        if (!DateTime.TryParse(dateText, CultureInfo.InvariantCulture, DateTimeStyles.AssumeLocal, out var dateTime))
            throw new InvalidOperationException("Tanggal dan waktu jadwal tidak valid.");
        var notes = LimitedText(root, "notes", 1000);
        DateTime? endDateTime = null;
        var endText = GetString(root, "endDateTime");
        if (!string.IsNullOrWhiteSpace(endText))
        {
            if (!DateTime.TryParse(endText, CultureInfo.InvariantCulture, DateTimeStyles.AssumeLocal, out var parsedEnd))
                throw new InvalidOperationException("Waktu selesai jadwal tidak valid.");
            if (parsedEnd < dateTime)
                throw new InvalidOperationException("Waktu selesai tidak boleh mendahului waktu mulai.");
            endDateTime = parsedEnd;
        }

        if (update)
        {
            var schedule = _data.Schedules.FirstOrDefault(item => item.Id == GetString(root, "id"))
                ?? throw new InvalidOperationException("Jadwal yang akan diubah tidak ditemukan.");
            schedule.Title = title;
            schedule.DateTime = dateTime;
            schedule.EndDateTime = endDateTime;
            schedule.Notes = notes;
        }
        else
        {
            _data.Schedules.Add(new RemmSchedule { Title = title, DateTime = dateTime, EndDateTime = endDateTime, Notes = notes });
        }
        PersistContentChanges();
        SendSnapshot();
        SendToast(update ? "Jadwal diperbarui." : "Jadwal ditambahkan.", "success");
    }

    private void DeleteSchedule(JsonElement root)
    {
        var removed = _data.Schedules.RemoveAll(item => item.Id == GetString(root, "id"));
        if (removed == 0)
            throw new InvalidOperationException("Jadwal tidak ditemukan.");
        PersistContentChanges();
        SendSnapshot();
        SendToast("Jadwal dihapus.", "success");
    }

    private void ToggleSchedule(JsonElement root)
    {
        var schedule = _data.Schedules.FirstOrDefault(item => item.Id == GetString(root, "id"))
            ?? throw new InvalidOperationException("Jadwal tidak ditemukan.");
        schedule.Completed = GetBoolean(root, "completed", !schedule.Completed);
        PersistContentChanges();
        SendSnapshot();
        SendToast(schedule.Completed ? "Acara ditandai selesai." : "Tanda selesai acara dibatalkan.", "success");
    }

    private void SaveSettings(JsonElement root)
    {
        _data = RemmDataService.Load();
        var settings = root.TryGetProperty("settings", out var settingsElement) ? settingsElement : default;
        if (settings.ValueKind != JsonValueKind.Object)
            throw new InvalidOperationException("Pengaturan tidak valid.");

        var projectName = LimitedText(root, "projectName", 48).Trim();
        var displayName = LimitedText(root, "displayName", 48).Trim();
        if (!string.IsNullOrWhiteSpace(projectName))
            _data.ProjectName = projectName;
        if (!string.IsNullOrWhiteSpace(displayName))
            _data.DisplayName = displayName;

        var theme = GetString(settings, "Theme");
        if (AllowedThemes.Contains(theme, StringComparer.Ordinal))
            _data.Settings.Theme = theme;
        var widgetMode = GetString(settings, "WidgetMode");
        if (widgetMode is "bar" or "mascot")
            _data.Settings.MascotMode = widgetMode == "mascot" ? "Image" : "Bar";
        var background = GetString(settings, "PanelBackground");
        var border = GetString(settings, "PanelBorder");
        if (IsHexColor(background))
            _data.Settings.PanelBackground = background;
        if (IsHexColor(border))
            _data.Settings.PanelBorder = border;

        var surfaceOpacity = Math.Clamp(
            GetNumber(settings, "PanelSurfaceOpacity", 1.0 - _data.Settings.PanelOpacity), 0.0, 1.0);
        _data.Settings.PanelSurfaceOpacity = surfaceOpacity;
        _data.Settings.PanelOpacity = 1.0 - surfaceOpacity;
        _data.Settings.DragEnabled = GetBoolean(settings, "DragEnabled", true);
        _data.Settings.AutoSnap = GetBoolean(settings, "AutoSnap", true);
        _data.Settings.AlwaysOnTop = GetBoolean(settings, "AlwaysOnTop", true);
        _data.Settings.RememberPanelPosition = GetBoolean(settings, "RememberPanelPosition", true);
        _data.Settings.RememberMascotPosition = GetBoolean(settings, "RememberMascotPosition", true);
        _data.Settings.NotificationsEnabled = GetBoolean(settings, "NotificationsEnabled", true);
        _data.Settings.NotificationSoundEnabled = GetBoolean(settings, "NotificationSoundEnabled", true);
        _data.Settings.NotificationMuted = GetBoolean(settings, "NotificationMuted", _data.Settings.NotificationMuted);
        var soundType = GetString(settings, "NotificationSoundType");
        if (soundType is "synth" or "custom")
            _data.Settings.NotificationSoundType = soundType;
        _data.Settings.NotificationLeadMinutes = Math.Clamp(GetInteger(settings, "NotificationLeadMinutes", 60), 0, 4320);
        _data.Settings.NotificationVolume = Math.Clamp(GetInteger(settings, "NotificationVolume", 75), 0, 100);
        _data.Settings.IntegrationEnabled = GetBoolean(settings, "IntegrationEnabled", _data.Settings.IntegrationEnabled);
        if (settings.TryGetProperty("IntegrationUrl", out _))
            _data.Settings.IntegrationUrl = LimitedText(settings, "IntegrationUrl", 300).Trim();
        if (settings.TryGetProperty("IntegrationToken", out _))
            _data.Settings.IntegrationToken = LimitedText(settings, "IntegrationToken", 300).Trim();
        _data.Settings.GoogleCalendarEnabled = GetBoolean(settings, "GoogleCalendarEnabled", _data.Settings.GoogleCalendarEnabled);
        if (settings.TryGetProperty("GoogleApiKey", out _))
            _data.Settings.GoogleApiKey = LimitedText(settings, "GoogleApiKey", 200).Trim();
        if (settings.TryGetProperty("GoogleCalendarId", out _))
            _data.Settings.GoogleCalendarId = LimitedText(settings, "GoogleCalendarId", 200).Trim();
        _data.Settings.AutoPeekDelaySeconds = Math.Clamp(GetInteger(settings, "AutoPeekDelaySeconds", 0), 0, 60);
        _data.Settings.InteractionBubbleEnabled = GetBoolean(settings, "InteractionBubbleEnabled", true);
        _data.Settings.InteractionSoundEnabled = GetBoolean(settings, "InteractionSoundEnabled", true);
        _data.Settings.HoverOpenDelayMs = Math.Clamp(GetInteger(settings, "HoverOpenDelayMs", 0), 0, 2000);
        _data.Settings.CloseTransitionMs = Math.Clamp(GetInteger(settings, "CloseTransitionMs", 0), 0, 2000);

        RemmDataService.Save(_data);
        ApplySettings(_data.Settings);
        _mascot.ApplySettings(_data.Settings);
        SendSnapshot();
        SendToast("Pengaturan disimpan.", "success");
    }

    private void SaveNotificationAudio(JsonElement root)
    {
        var fileName = GetString(root, "filename");
        var extension = Path.GetExtension(fileName).ToLowerInvariant();
        if (extension is not (".mp3" or ".wav"))
            throw new InvalidOperationException("Pilih file berformat MP3 atau WAV.");

        var dataUrl = GetString(root, "dataUrl");
        var separator = dataUrl.IndexOf(',');
        if (separator < 0)
            throw new InvalidOperationException("Data audio tidak valid.");
        byte[] bytes;
        try { bytes = Convert.FromBase64String(dataUrl[(separator + 1)..]); }
        catch (FormatException) { throw new InvalidOperationException("Data audio tidak valid."); }
        if (bytes.Length == 0 || bytes.Length > 5 * 1024 * 1024)
            throw new InvalidOperationException("Ukuran audio harus maksimal 5 MB.");

        var isMp3 = extension == ".mp3"
            && bytes.Length >= 3
            && ((bytes[0] == (byte)'I' && bytes[1] == (byte)'D' && bytes[2] == (byte)'3')
                || (bytes[0] == 0xFF && (bytes[1] & 0xE0) == 0xE0));
        var isWav = extension == ".wav"
            && bytes.Length >= 12
            && Encoding.ASCII.GetString(bytes, 0, 4) == "RIFF"
            && Encoding.ASCII.GetString(bytes, 8, 4) == "WAVE";
        if (!isMp3 && !isWav)
            throw new InvalidOperationException("Isi file tidak cocok dengan format MP3 atau WAV.");

        var folder = RemmDataService.AudioFolder;
        Directory.CreateDirectory(folder);
        var storedName = "notification" + extension;
        var target = Path.Combine(folder, storedName);
        var temporary = target + ".tmp";
        try
        {
            File.WriteAllBytes(temporary, bytes);
            File.Move(temporary, target, true);
            var oppositeExt = extension == ".mp3" ? ".wav" : ".mp3";
            var staleFile = Path.Combine(folder, "notification" + oppositeExt);
            if (File.Exists(staleFile))
                File.Delete(staleFile);
        }
        finally
        {
            if (File.Exists(temporary)) File.Delete(temporary);
        }

        _data = RemmDataService.Load();
        _data.Settings.NotificationCustomAudioFile = storedName;
        RemmDataService.Save(_data);
        SendSnapshot();
        SendToast("Audio notifikasi kustom tersimpan.", "success");
    }

    private void SaveMascotPose(JsonElement root)
    {
        var mode = GetString(root, "mode").ToLowerInvariant();
        if (mode == "reset_all")
        {
            _data = RemmDataService.Load();
            _data.Settings.PeekImagePath = "";
            _data.Settings.IdleImagePath = "";
            _data.Settings.PointingImagePath = "";
            _data.Settings.AlertImagePath = "";
            _data.Settings.AvatarImagePath = "";
            RemmDataService.Save(_data);

            var posesDir = RemmDataService.PosesFolder;
            if (Directory.Exists(posesDir))
            {
                foreach (var baseName in new[] { "peek", "idle", "pointing", "alert", "avatar" })
                {
                    foreach (var ext in new[] { ".png", ".jpg", ".gif" })
                    {
                        var candidate = Path.Combine(posesDir, baseName + ext);
                        try
                        {
                            if (File.Exists(candidate))
                                File.Delete(candidate);
                        }
                        catch (Exception ex)
                        {
                            System.Diagnostics.Trace.TraceError($"Could not delete pose file '{candidate}': {ex}");
                        }
                    }
                }
            }

            _mascot.ApplySettings(_data.Settings);
            _mascot.RefreshPose();
            SendSnapshot();
            SendToast("Semua pose dan avatar direset ke default.", "success");
            return;
        }

        var dataUrl = GetString(root, "dataUrl");
        if (mode is not ("peek" or "idle" or "pointing" or "alert" or "avatar"))
            throw new InvalidOperationException("Jenis pose mascot tidak valid.");

        const string pngPrefix = "data:image/png;base64,";
        const string jpegPrefix = "data:image/jpeg;base64,";
        const string gifPrefix = "data:image/gif;base64,";
        string mime;
        string extension;
        string encoded;
        if (dataUrl.StartsWith(pngPrefix, StringComparison.OrdinalIgnoreCase))
        {
            mime = "image/png";
            extension = ".png";
            encoded = dataUrl[pngPrefix.Length..];
        }
        else if (dataUrl.StartsWith(jpegPrefix, StringComparison.OrdinalIgnoreCase))
        {
            mime = "image/jpeg";
            extension = ".jpg";
            encoded = dataUrl[jpegPrefix.Length..];
        }
        else if (dataUrl.StartsWith(gifPrefix, StringComparison.OrdinalIgnoreCase))
        {
            mime = "image/gif";
            extension = ".gif";
            encoded = dataUrl[gifPrefix.Length..];
        }
        else
        {
            throw new InvalidOperationException("Pilih file PNG, JPEG, atau GIF.");
        }

        byte[] bytes;
        try { bytes = Convert.FromBase64String(encoded); }
        catch (FormatException) { throw new InvalidOperationException("File gambar tidak valid."); }
        if (bytes.Length == 0 || bytes.Length > 5 * 1024 * 1024 || !HasValidImageHeader(bytes, mime))
            throw new InvalidOperationException("Gambar harus berupa PNG, JPEG, atau GIF yang valid dan berukuran maksimal 5 MB.");

        var folder = RemmDataService.PosesFolder;
        Directory.CreateDirectory(folder);
        var path = Path.Combine(folder, mode + extension);
        var tempPath = path + ".tmp";
        try
        {
            File.WriteAllBytes(tempPath, bytes);
            File.Move(tempPath, path, true);
            foreach (var staleExt in new[] { ".png", ".jpg", ".gif" })
            {
                if (string.Equals(staleExt, extension, StringComparison.OrdinalIgnoreCase))
                    continue;
                var stalePath = Path.Combine(folder, mode + staleExt);
                if (File.Exists(stalePath))
                    File.Delete(stalePath);
            }
        }
        finally
        {
            if (File.Exists(tempPath))
                File.Delete(tempPath);
        }

        _data = RemmDataService.Load();
        switch (mode)
        {
            case "peek": _data.Settings.PeekImagePath = path; break;
            case "idle": _data.Settings.IdleImagePath = path; break;
            case "pointing": _data.Settings.PointingImagePath = path; break;
            case "alert": _data.Settings.AlertImagePath = path; break;
            case "avatar": _data.Settings.AvatarImagePath = path; break;
        }
        RemmDataService.Save(_data);
        if (mode != "avatar")
        {
            _mascot.ApplySettings(_data.Settings);
            _mascot.RefreshPose();
        }
        SendSnapshot();
        SendToast(mode == "avatar" ? "Avatar header disimpan." : "Gambar pose disimpan.", "success");
    }

    private static bool HasValidImageHeader(byte[] bytes, string mime)
    {
        if (mime == "image/png")
            return bytes.Length >= 8 && bytes[0] == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47
                && bytes[4] == 0x0D && bytes[5] == 0x0A && bytes[6] == 0x1A && bytes[7] == 0x0A;
        if (mime == "image/gif")
            return bytes.Length >= 6
                && bytes[0] == (byte)'G' && bytes[1] == (byte)'I' && bytes[2] == (byte)'F'
                && bytes[3] == (byte)'8' && (bytes[4] == (byte)'7' || bytes[4] == (byte)'9') && bytes[5] == (byte)'a';
        return bytes.Length >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF;
    }

    private void ExportBackup()
    {
        var dialog = new SaveFileDialog
        {
            Title = "Ekspor backup REMM(!)E",
            Filter = "JSON backup (*.json)|*.json",
            DefaultExt = ".json",
            AddExtension = true,
            FileName = $"remm-backup-{DateTime.Now:yyyyMMdd-HHmmss}.json"
        };
        if (dialog.ShowDialog(this) != true)
            return;
        RemmDataService.ExportBackup(RemmDataService.Load(), dialog.FileName);
        SendToast("Backup berhasil diekspor (token API tidak disertakan).", "success");
    }

    private void ImportBackup()
    {
        var dialog = new OpenFileDialog
        {
            Title = "Pulihkan backup REMM(!)E",
            Filter = "JSON backup (*.json)|*.json",
            CheckFileExists = true,
            Multiselect = false
        };
        if (dialog.ShowDialog(this) != true)
            return;
        if (MessageBox.Show(
                "Memulihkan backup akan mengganti tugas, rutinitas, jadwal, dan pengaturan lokal saat ini. Lanjutkan?",
                "Pulihkan backup",
                MessageBoxButton.YesNo,
                MessageBoxImage.Warning) != MessageBoxResult.Yes)
            return;

        RemmDataService.ImportBackup(dialog.FileName);
        _data = RemmDataService.Load();
        ApplySettings(_data.Settings);
        _mascot.ApplySettings(_data.Settings);
        SendSnapshot();
        SendToast("Backup berhasil dipulihkan.", "success");
    }

    private void ExitApplication()
    {
        if (MessageBox.Show("Keluar dari REMM(!)E?", "Keluar", MessageBoxButton.YesNo, MessageBoxImage.Question) == MessageBoxResult.Yes)
            Application.Current.Shutdown();
    }

    private void PersistContentChanges()
    {
        var latest = RemmDataService.Load();
        latest.Tasks = _data.Tasks;
        latest.Routines = _data.Routines;
        latest.Schedules = _data.Schedules;
        latest.ProjectName = _data.ProjectName;
        latest.DisplayName = _data.DisplayName;
        _data = latest;
        RemmDataService.Save(_data);
    }

    private void SendSnapshot()
    {
        if (Browser.CoreWebView2 is null)
            return;
        _data = RemmDataService.Load();
        var query = _searchQuery.Trim();
        var filteredTasks = _data.Tasks.Where(task =>
            (_taskPriorityFilter == "Semua" || task.Priority == _taskPriorityFilter)
            && MatchesSearch(task.Title, task.Notes, query)).ToList();
        var filteredRoutines = _data.Routines.Where(item => MatchesSearch(item.Title, $"{item.Schedule} {item.Notes}", query)).ToList();
        var filteredSchedules = _data.Schedules.Where(item => MatchesSearch(item.Title, item.Notes, query)).ToList();
        var avatarUrl = BuildPoseUrl(_data.Settings.AvatarImagePath);
        var poseUrls = new
        {
            peek = BuildPoseUrl(_data.Settings.PeekImagePath),
            idle = BuildPoseUrl(_data.Settings.IdleImagePath),
            pointing = BuildPoseUrl(_data.Settings.PointingImagePath),
            alert = BuildPoseUrl(_data.Settings.AlertImagePath),
            avatar = avatarUrl
        };
        var payload = JsonSerializer.Serialize(new
        {
            type = "snapshot",
            data = _data,
            avatarUrl,
            poseUrls,
            filteredTasks,
            filteredRoutines,
            filteredSchedules
        }, WebJsonOptions);
        Browser.CoreWebView2.PostWebMessageAsJson(payload);
    }

    private static string BuildPoseUrl(string? posePath)
    {
        if (string.IsNullOrWhiteSpace(posePath) || !File.Exists(posePath))
            return "";
        var poseFolder = Path.GetFullPath(RemmDataService.PosesFolder);
        var fullPath = Path.GetFullPath(posePath);
        if (!string.Equals(Path.GetDirectoryName(fullPath), poseFolder, StringComparison.OrdinalIgnoreCase))
            return "";
        var ticks = File.GetLastWriteTimeUtc(fullPath).Ticks;
        return $"https://pose.local/{Uri.EscapeDataString(Path.GetFileName(fullPath))}?v={ticks}";
    }

    private void UpdateSearch(JsonElement root)
    {
        _searchQuery = GetString(root, "query").Trim();
        if (_searchQuery.Length > 120)
            _searchQuery = _searchQuery[..120];
        var filter = GetString(root, "priority");
        _taskPriorityFilter = filter is "Tinggi" or "Sedang" or "Rendah" ? filter : "Semua";
        SendSnapshot();
    }

    private static bool MatchesSearch(string title, string notes, string query) =>
        string.IsNullOrWhiteSpace(query)
        || title.Contains(query, StringComparison.OrdinalIgnoreCase)
        || notes.Contains(query, StringComparison.OrdinalIgnoreCase);

    private void SendToast(string text, string kind)
    {
        if (Browser.CoreWebView2 is null)
            return;
        Browser.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new { type = "toast", message = text, kind }));
    }

    private static string RequiredText(JsonElement root, string name, string label)
    {
        var value = GetString(root, name).Trim();
        if (string.IsNullOrWhiteSpace(value))
            throw new InvalidOperationException($"{label} wajib diisi.");
        if (value.Length > 180)
            throw new InvalidOperationException($"{label} maksimal 180 karakter.");
        return value;
    }

    private static string LimitedText(JsonElement root, string name, int maxLength)
    {
        var value = GetString(root, name);
        if (value.Length > maxLength)
            throw new InvalidOperationException($"Teks terlalu panjang (maksimal {maxLength} karakter).");
        return value;
    }

    private static string GetString(JsonElement root, string name) =>
        root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString() ?? ""
            : "";

    private static double GetNumber(JsonElement root, string name, double fallback = 0) =>
        root.TryGetProperty(name, out var value) && value.TryGetDouble(out var result) && double.IsFinite(result)
            ? result
            : fallback;

    private static int GetInteger(JsonElement root, string name, int fallback) =>
        root.TryGetProperty(name, out var value) && value.TryGetInt32(out var result) ? result : fallback;

    private static bool GetBoolean(JsonElement root, string name, bool fallback) =>
        root.TryGetProperty(name, out var value) && value.ValueKind is JsonValueKind.True or JsonValueKind.False
            ? value.GetBoolean()
            : fallback;

    private static bool IsHexColor(string value) =>
        value.Length == 7 && value[0] == '#'
        && value.AsSpan(1).ToString().All(Uri.IsHexDigit);
}
