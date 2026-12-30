using System;
using System.Collections.Generic;

namespace RemmI.Models;

public sealed class RemmTask
{
    public string Id { get; set; } = Guid.NewGuid().ToString();
    public string Title { get; set; } = "";
    public string Priority { get; set; } = "Sedang";
    public bool Completed { get; set; }
    public DateTime? Deadline { get; set; }
    public string Notes { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.Now;
    public DateTime UpdatedAt { get; set; } = DateTime.Now;
}

public sealed class RemmRoutine
{
    public string Id { get; set; } = Guid.NewGuid().ToString();
    public string Title { get; set; } = "";
    public DateTime CreatedDate { get; set; } = DateTime.Today;
    public string Notes { get; set; } = "";
    public string Schedule { get; set; } = "";
    public bool IsActive { get; set; } = true;
    public List<RemmRoutineLog> Entries { get; set; } = new();
}

public sealed class RemmRoutineLog
{
    public DateTime Date { get; set; } = DateTime.Today;
    public bool Completed { get; set; }
    public string Notes { get; set; } = "";
}

public sealed class RemmSchedule
{
    public string Id { get; set; } = Guid.NewGuid().ToString();
    public string Title { get; set; } = "";
    public DateTime DateTime { get; set; } = DateTime.Now;
    public DateTime? EndDateTime { get; set; }
    public string Notes { get; set; } = "";
    public bool Completed { get; set; }
}

public sealed class RemmSettings
{
    public string Theme { get; set; } = "Soft Sakura Pink";
    public string PanelMode { get; set; } = "Mode Bar";
    public string MascotMode { get; set; } = "Image";
    public double PanelOpacity { get; set; } = 0.05;
    public double? PanelSurfaceOpacity { get; set; }
    public string PanelBackground { get; set; } = "#F7E8EE";
    public string PanelBorder { get; set; } = "#EF9FBA";
    public bool AutoSnap { get; set; } = true;
    public bool AlwaysOnTop { get; set; } = true;
    public int PeekVisiblePercent { get; set; } = 50;
    public bool DragEnabled { get; set; } = true;
    public double MascotLeft { get; set; } = double.NaN;
    public double MascotTop { get; set; } = double.NaN;
    public bool RememberMascotPosition { get; set; } = true;
    public bool NotificationsEnabled { get; set; } = true;
    public bool NotificationSoundEnabled { get; set; } = true;
    public int NotificationLeadMinutes { get; set; } = 60;
    public int NotificationVolume { get; set; } = 75;
    public bool NotificationMuted { get; set; }
    public string NotificationSoundType { get; set; } = "synth";
    public string NotificationCustomAudioFile { get; set; } = "";
    public int AutoPeekDelaySeconds { get; set; } = 0;
    public bool InteractionBubbleEnabled { get; set; } = true;
    public bool InteractionSoundEnabled { get; set; } = true;
    public int HoverOpenDelayMs { get; set; } = 0;
    public int CloseTransitionMs { get; set; } = 0;
    public string NotificationSound { get; set; } = "Synth Chime (Web Audio)";
    public string IntegrationUrl { get; set; } = "";
    public string IntegrationToken { get; set; } = "";
    public bool IntegrationEnabled { get; set; }
    public string GoogleApiKey { get; set; } = "";
    public string GoogleCalendarId { get; set; } = "primary";
    public bool GoogleCalendarEnabled { get; set; }
    public string IdleImagePath { get; set; } = "";
    public string PeekImagePath { get; set; } = "";
    public string PointingImagePath { get; set; } = "";
    public string AlertImagePath { get; set; } = "";
    public string AvatarImagePath { get; set; } = "";
    public double PanelLeft { get; set; } = double.NaN;
    public double PanelTop { get; set; } = double.NaN;
    public bool RememberPanelPosition { get; set; } = true;
    public int PanelLayoutVersion { get; set; } = 2;
}

public sealed class RemmData
{
    public List<RemmTask> Tasks { get; set; } = new();
    public List<RemmRoutine> Routines { get; set; } = new();
    public List<RemmSchedule> Schedules { get; set; } = new();
    public string ProjectName { get; set; } = "REMM(!)E";
    public string DisplayName { get; set; } = "Maskot Denia";
    public RemmSettings Settings { get; set; } = new();
}
