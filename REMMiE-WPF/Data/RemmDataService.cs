using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using RemmI.Models;

namespace RemmI.Data;

public static class RemmDataService
{
    private const string DpapiPrefix = "dpapi:";
    private const uint CryptProtectUiForbidden = 0x1;

    private static readonly JsonSerializerOptions Options = new()
    {
        WriteIndented = true,
        NumberHandling = JsonNumberHandling.AllowNamedFloatingPointLiterals
    };

    private static string Folder
    {
        get
        {
            var overrideFolder = Environment.GetEnvironmentVariable("REMMI_DATA_DIRECTORY");
            return string.IsNullOrWhiteSpace(overrideFolder)
                ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "REMM-i")
                : Path.GetFullPath(overrideFolder);
        }
    }

    public static string DataFolder => Folder;
    public static string PosesFolder => Path.Combine(Folder, "poses");
    public static string AudioFolder => Path.Combine(Folder, "audio");
    public static string DataFilePath => Path.Combine(Folder, "remm-data.json");

    public static RemmData Load()
    {
        try
        {
            if (!File.Exists(DataFilePath))
            {
                var defaultData = CreateDefault();
                Save(defaultData);
                return defaultData;
            }

            var json = File.ReadAllText(DataFilePath);
            var data = JsonSerializer.Deserialize<RemmData>(json, Options) ?? CreateDefault();
            Normalize(data);
            data.Settings.IntegrationToken = UnprotectSecret(data.Settings.IntegrationToken);
            data.Settings.GoogleApiKey = UnprotectSecret(data.Settings.GoogleApiKey);
            return data;
        }
        catch (Exception ex)
        {
            Trace.TraceError($"Could not load REMM(!)E data from '{DataFilePath}': {ex}");
            try
            {
                if (File.Exists(DataFilePath))
                {
                    var backupPath = Path.Combine(Folder, $"remm-data.corrupt-{DateTime.Now:yyyyMMdd-HHmmss}.json");
                    File.Copy(DataFilePath, backupPath, overwrite: true);
                }
            }
            catch { }
            return CreateDefault();
        }
    }

    public static void Save(RemmData data)
    {
        ArgumentNullException.ThrowIfNull(data);
        Normalize(data);
        var persisted = Clone(data);
        Normalize(persisted);
        persisted.Settings.IntegrationToken = ProtectSecret(persisted.Settings.IntegrationToken);
        persisted.Settings.GoogleApiKey = ProtectSecret(persisted.Settings.GoogleApiKey);

        Directory.CreateDirectory(Folder);
        var tempPath = Path.Combine(Folder, $".remm-data-{Guid.NewGuid():N}.tmp");
        try
        {
            File.WriteAllText(tempPath, JsonSerializer.Serialize(persisted, Options));
            File.Move(tempPath, DataFilePath, true);
        }
        finally
        {
            if (File.Exists(tempPath))
                File.Delete(tempPath);
        }
    }

    public static void ExportBackup(RemmData data, string path)
    {
        ArgumentNullException.ThrowIfNull(data);
        ArgumentException.ThrowIfNullOrWhiteSpace(path);
        var fullPath = Path.GetFullPath(path);
        var directory = Path.GetDirectoryName(fullPath);
        if (!string.IsNullOrEmpty(directory))
            Directory.CreateDirectory(directory);

        // Strip sensitive credentials from exported JSON backups.
        var clone = Clone(data);
        Normalize(clone);
        clone.Settings.IntegrationToken = "";
        clone.Settings.GoogleApiKey = "";
        File.WriteAllText(fullPath, JsonSerializer.Serialize(clone, Options));
    }

    public static void ImportBackup(string path)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(path);
        var json = File.ReadAllText(path);
        var data = JsonSerializer.Deserialize<RemmData>(json, Options)
            ?? throw new InvalidDataException("File backup REMM(!)E tidak valid.");
        Normalize(data);

        // Sanitize local file paths so backups imported from another device do not leave broken references.
        data.Settings.IdleImagePath = SanitizePosePath(data.Settings.IdleImagePath);
        data.Settings.PeekImagePath = SanitizePosePath(data.Settings.PeekImagePath);
        data.Settings.PointingImagePath = SanitizePosePath(data.Settings.PointingImagePath);
        data.Settings.AlertImagePath = SanitizePosePath(data.Settings.AlertImagePath);
        data.Settings.AvatarImagePath = SanitizePosePath(data.Settings.AvatarImagePath);
        data.Settings.NotificationCustomAudioFile = SanitizeAudioFileName(data.Settings.NotificationCustomAudioFile);
        data.Settings.IntegrationToken = UnprotectSecret(data.Settings.IntegrationToken);
        data.Settings.GoogleApiKey = UnprotectSecret(data.Settings.GoogleApiKey);

        Save(data);
    }

    private static string SanitizePosePath(string? candidate)
    {
        if (string.IsNullOrWhiteSpace(candidate))
            return "";
        try
        {
            var poseFolder = Path.GetFullPath(PosesFolder);
            var fullPath = Path.GetFullPath(candidate);
            if (string.Equals(Path.GetDirectoryName(fullPath), poseFolder, StringComparison.OrdinalIgnoreCase)
                && File.Exists(fullPath))
                return fullPath;
        }
        catch { }
        return "";
    }

    private static string SanitizeAudioFileName(string? fileName)
    {
        if (string.IsNullOrWhiteSpace(fileName))
            return "";
        try
        {
            var safeName = Path.GetFileName(fileName);
            var audioPath = Path.Combine(AudioFolder, safeName);
            return File.Exists(audioPath) ? safeName : "";
        }
        catch { }
        return "";
    }

    private static RemmData Clone(RemmData data) =>
        JsonSerializer.Deserialize<RemmData>(JsonSerializer.Serialize(data, Options), Options) ?? CreateDefault();

    private static void Normalize(RemmData data)
    {
        data.Tasks ??= new List<RemmTask>();
        data.Routines ??= new List<RemmRoutine>();
        foreach (var routine in data.Routines)
        {
            if (routine is null)
                continue;
            routine.Entries ??= new List<RemmRoutineLog>();
            foreach (var entry in routine.Entries)
                if (entry is not null)
                    entry.Notes ??= "";
        }
        data.Schedules ??= new List<RemmSchedule>();
        data.Settings ??= new RemmSettings();
        data.ProjectName ??= "REMM(!)E";
        if (string.Equals(data.ProjectName, "REMM(i)E", StringComparison.Ordinal))
            data.ProjectName = "REMM(!)E";
        data.DisplayName ??= "Maskot Denia";
    }

    private static RemmData CreateDefault() => new()
    {
        Tasks = new List<RemmTask>(),
        Routines = new List<RemmRoutine>(),
        Schedules = new List<RemmSchedule>(),
        Settings = new RemmSettings()
    };

    private static string ProtectSecret(string? plain)
    {
        if (string.IsNullOrWhiteSpace(plain))
            return "";
        if (plain.StartsWith(DpapiPrefix, StringComparison.Ordinal))
            return plain;

        var raw = Encoding.UTF8.GetBytes(plain);
        var inBlob = default(DataBlob);
        var outBlob = default(DataBlob);
        try
        {
            inBlob = CreateBlob(raw);
            if (!CryptProtectData(ref inBlob, null, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, CryptProtectUiForbidden, ref outBlob))
                throw new InvalidOperationException($"CryptProtectData failed with error {Marshal.GetLastWin32Error()}.");

            var encrypted = new byte[outBlob.cbData];
            Marshal.Copy(outBlob.pbData, encrypted, 0, outBlob.cbData);
            return DpapiPrefix + Convert.ToBase64String(encrypted);
        }
        catch (Exception ex)
        {
            Trace.TraceError($"Could not encrypt secret with DPAPI: {ex}");
            return plain;
        }
        finally
        {
            if (inBlob.pbData != IntPtr.Zero)
                Marshal.FreeHGlobal(inBlob.pbData);
            if (outBlob.pbData != IntPtr.Zero)
                LocalFree(outBlob.pbData);
        }
    }

    private static string UnprotectSecret(string? stored)
    {
        if (string.IsNullOrWhiteSpace(stored))
            return "";
        if (!stored.StartsWith(DpapiPrefix, StringComparison.Ordinal))
            return stored;

        var inBlob = default(DataBlob);
        var outBlob = default(DataBlob);
        try
        {
            var encrypted = Convert.FromBase64String(stored[DpapiPrefix.Length..]);
            inBlob = CreateBlob(encrypted);
            if (!CryptUnprotectData(ref inBlob, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, CryptProtectUiForbidden, ref outBlob))
                throw new InvalidOperationException($"CryptUnprotectData failed with error {Marshal.GetLastWin32Error()}.");

            var decrypted = new byte[outBlob.cbData];
            Marshal.Copy(outBlob.pbData, decrypted, 0, outBlob.cbData);
            return Encoding.UTF8.GetString(decrypted);
        }
        catch (Exception ex)
        {
            Trace.TraceError($"Could not decrypt DPAPI secret: {ex}");
            return "";
        }
        finally
        {
            if (inBlob.pbData != IntPtr.Zero)
                Marshal.FreeHGlobal(inBlob.pbData);
            if (outBlob.pbData != IntPtr.Zero)
                LocalFree(outBlob.pbData);
        }
    }

    private static DataBlob CreateBlob(byte[] bytes)
    {
        var ptr = Marshal.AllocHGlobal(bytes.Length);
        Marshal.Copy(bytes, 0, ptr, bytes.Length);
        return new DataBlob { cbData = bytes.Length, pbData = ptr };
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct DataBlob
    {
        public int cbData;
        public IntPtr pbData;
    }

    [DllImport("crypt32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CryptProtectData(
        ref DataBlob pDataIn,
        string? szDataDescr,
        IntPtr pOptionalEntropy,
        IntPtr pvReserved,
        IntPtr pPromptStruct,
        uint dwFlags,
        ref DataBlob pDataOut);

    [DllImport("crypt32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CryptUnprotectData(
        ref DataBlob pDataIn,
        IntPtr ppszDataDescr,
        IntPtr pOptionalEntropy,
        IntPtr pvReserved,
        IntPtr pPromptStruct,
        uint dwFlags,
        ref DataBlob pDataOut);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr LocalFree(IntPtr hMem);
}
