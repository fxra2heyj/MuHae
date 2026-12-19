; Inno Setup 6. Build: .\build.ps1 (setelah PyInstaller menghasilkan dist\MuHae)
#define AppName "MuHae"
#define AppVer "0.1.3-alpha"

[Setup]
AppId={{6F1B7C0E-3D52-4B7A-9E0A-4D7C5A1E2B90}
AppName={#AppName}
AppVersion={#AppVer}
AppVerName={#AppName} {#AppVer}
AppPublisher=JoeeJu
AppPublisherURL=https://github.com/fxra2heyj/MuHae
AppSupportURL=https://github.com/fxra2heyj/MuHae
DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ArchitecturesInstallIn64BitMode=x64compatible
ArchitecturesAllowed=x64compatible
OutputDir=..\dist\installer
OutputBaseFilename=MuHae-Setup-{#AppVer}
SetupIconFile=..\static\icons\app.ico
UninstallDisplayIcon={app}\MuHae.exe
VersionInfoVersion=0.1.3.0
VersionInfoCompany=JoeeJu
VersionInfoDescription=MuHae Setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
DisableProgramGroupPage=yes
CloseApplications=force
RestartApplications=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Buat pintasan di Desktop"; GroupDescription: "Pintasan:"

[Files]
Source: "..\dist\MuHae\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\MuHae.exe"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\MuHae.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\MuHae.exe"; Description: "Buka MuHae"; Flags: nowait postinstall skipifsilent
; Pembaruan senyap dari dalam aplikasi: buka lagi MuHae setelah selesai (RestartApplications tidak andal untuk aplikasi tanpa Restart Manager).
Filename: "{app}\MuHae.exe"; Flags: nowait; Check: WizardSilent

[Code]
function WebView2Installed(): Boolean;
var v: String;
begin
  Result := RegQueryStringValue(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', v)
         or RegQueryStringValue(HKCU, 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', v);
  if Result then Result := (v <> '') and (v <> '0.0.0.0');
end;

procedure CurStepChanged(CurStep: TSetupStep);
var f: String; rc: Integer;
begin
  if (CurStep = ssPostInstall) and (not WebView2Installed()) and (not WizardSilent()) then
    if MsgBox('MuHae butuh Microsoft Edge WebView2 Runtime (gratis, dari Microsoft) dan belum terpasang. Unduh dan pasang sekarang?', mbConfirmation, MB_YESNO) = IDYES then
      try
        f := ExpandConstant('{tmp}\MicrosoftEdgeWebview2Setup.exe');
        DownloadTemporaryFile('https://go.microsoft.com/fwlink/p/?LinkId=2124703', 'MicrosoftEdgeWebview2Setup.exe', '', nil);
        Exec(f, '/silent /install', '', SW_SHOW, ewWaitUntilTerminated, rc);
      except
        MsgBox('Gagal mengunduh. Pasang manual dari https://go.microsoft.com/fwlink/p/?LinkId=2124703', mbError, MB_OK);
      end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if (CurUninstallStep = usPostUninstall) and (not UninstallSilent()) then
    if MsgBox('Hapus juga data MuHae (login, setelan, riwayat) di folder pengguna?', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      DelTree(ExpandConstant('{localappdata}\MuHae'), True, True, True);
end;
