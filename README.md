# REMM(!)E — Windows Desktop

REMM(!)E adalah aplikasi maskot mengambang dan produktivitas personal untuk Windows. WPF menangani shell window native dan integrasi desktop; WebView2 merender antarmuka HTML/CSS/JavaScript; C# mengelola data lokal, validasi, perilaku window, pengaturan, serta backup/restore.

## Persyaratan

- Windows 10 atau 11
- .NET 8 SDK (untuk build dari source)
- Microsoft Edge WebView2 Runtime (untuk menjalankan aplikasi)

## Build & Jalankan dari Source

```powershell
dotnet restore .\REMMiE-WPF\REMMiE-WPF.csproj
dotnet build .\REMMiE-WPF\REMMiE-WPF.csproj -c Release
dotnet run --project .\REMMiE-WPF\REMMiE-WPF.csproj
```

Untuk sekalian membuat paket EXE single-file secara otomatis saat build, tambahkan `-p:AutoPackage=true`.

## Publish EXE Self-Contained (x64)

```powershell
dotnet publish .\REMMiE-WPF\REMMiE-WPF.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:DebugType=None -p:DebugSymbols=false -o .\publish-output
```

Folder `publish-output\` berisi `REMMiE.exe` dan folder `WebUI\`. Biarkan folder `WebUI\` tetap berdampingan dengan `REMMiE.exe`.

## Struktur Project

- `REMMiE-WPF\` — proyek utama C# WPF + WebView2 (`REMMiE-WPF.csproj`).
  - `Models\RemmModels.cs` — model tugas, rutinitas, jadwal, dan pengaturan.
  - `Data\RemmDataService.cs` — penyimpanan JSON lokal dan backup/restore.
  - `MascotWindow.xaml(.cs)` — jendela maskot / mode bar mengambang.
  - `PanelWindow.xaml(.cs)` — jendela panel utama dan bridge ke WebUI.
  - `WebViewHostService.cs` — konfigurasi WebView2 dan virtual host lokal.
  - `WebUI\` — HTML, CSS, dan JavaScript antarmuka panel.
  - `Assets\mascot.png` — aset gambar maskot bawaan.
- `.github\workflows\build-csharp-wpf.yml` — workflow CI untuk build dan rilis otomatis.
- `CONTOH JADI\` — referensi tangkapan layar dan demo UI.

## Penyimpanan Data Lokal

Untuk menjaga kompatibilitas dengan data yang sudah ada, lokasi default tetap menggunakan `%APPDATA%\REMM-i\` (dapat di-override melalui environment variable `REMMI_DATA_DIRECTORY`):

- `remm-data.json` — tugas, rutinitas, jadwal, dan pengaturan.
- `poses\` — gambar pose maskot dan avatar header yang diunggah.
- `audio\` — audio notifikasi kustom (`.mp3` / `.wav`).
- `crash.log` — catatan error tak tertangani (rotasi otomatis pada 1 MB).
