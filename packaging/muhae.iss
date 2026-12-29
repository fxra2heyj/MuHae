; Inno Setup 6. Build: .\packaging\build.ps1 (setelah PyInstaller menghasilkan dist\MuHae)
#define AppName "MuHae"
#define AppVer "0.5.1"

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
; dialog: Setup itself finds a copy installed for all users and asks Windows for permission (never restart {srcexe} from [Code]: Windows denies it)
PrivilegesRequiredOverridesAllowed=dialog
MinVersion=10.0.14393
ArchitecturesInstallIn64BitMode=x64compatible
ArchitecturesAllowed=x64compatible
OutputDir=..\dist\installer
OutputBaseFilename=MuHae-Setup-{#AppVer}
SetupIconFile=..\static\icons\app.ico
UninstallDisplayIcon={app}\MuHae.exe
VersionInfoVersion=0.5.1.0
VersionInfoCompany=JoeeJu
VersionInfoDescription=MuHae Setup
Compression=lzma2/ultra64
LZMAUseSeparateProcess=yes
SolidCompression=yes
WizardStyle=modern dark
DisableProgramGroupPage=yes
ShowLanguageDialog=no
CloseApplications=force
RestartApplications=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
; Partial Indonesian translation: Inno Setup falls back to English for any message not listed in it.
Name: "indonesian"; MessagesFile: "Indonesian.isl"

[CustomMessages]
english.TaskDesktop=Create a Desktop shortcut
english.TaskGroupIcons=Shortcuts:
english.TaskStartup=Start MuHae with Windows
english.TaskGroupStartup=Startup:
english.RunApp=Open MuHae
english.NeedWebView2=MuHae needs the Microsoft Edge WebView2 Runtime (free, from Microsoft) and it is not installed. Download and install it now?
english.WebView2Failed=Download failed. Install it manually from https://go.microsoft.com/fwlink/p/?LinkId=2124703
english.DeleteData=Also delete MuHae data (sign-in, settings, history) in your user folder?
indonesian.TaskDesktop=Buat pintasan di Desktop
indonesian.TaskGroupIcons=Pintasan:
indonesian.TaskStartup=Jalankan MuHae saat Windows mulai
indonesian.TaskGroupStartup=Startup:
indonesian.RunApp=Buka MuHae
indonesian.NeedWebView2=MuHae butuh Microsoft Edge WebView2 Runtime (gratis, dari Microsoft) dan belum terpasang. Unduh dan pasang sekarang?
indonesian.WebView2Failed=Gagal mengunduh. Pasang manual dari https://go.microsoft.com/fwlink/p/?LinkId=2124703
indonesian.DeleteData=Hapus juga data MuHae (login, setelan, riwayat) di folder pengguna?

english.UiTagline=YouTube Music for your desktop, with synced lyrics
english.UiInstall=Install
english.UiUpdate=Update
english.UiTitleInstall=Install MuHae
english.UiTitleUpdate=Update MuHae
english.UiFrom=From %1 to %2
english.UiDesktop=Desktop shortcut
english.UiStartup=Start with Windows
english.UiFolder=Folder
english.UiChange=Change
english.UiPick=Choose where to install MuHae
english.UiInstalling=Installing MuHae
english.UiUpdating=Updating MuHae
english.UiWait=This only takes a moment.
english.UiRestart=MuHae opens again when it is done.
english.UiDone=MuHae is ready
english.UiDoneSub=Search a song and press play. No account needed.
english.UiOpen=Open MuHae
english.UiClose=Close
english.UiRunning=MuHae is open
english.UiRunningSub=Setup closes it for you to continue.
english.UiContinue=Close MuHae and continue
english.UiFailed=Setup could not draw its window on this PC. Open the installer again and it will use the standard one.
english.UiLicense=Version %1  ·  Open source, MIT License
indonesian.UiTagline=YouTube Music di desktop, dengan lirik tersinkron
indonesian.UiInstall=Pasang
indonesian.UiUpdate=Perbarui
indonesian.UiTitleInstall=Pasang MuHae
indonesian.UiTitleUpdate=Perbarui MuHae
indonesian.UiFrom=Dari %1 ke %2
indonesian.UiDesktop=Pintasan di Desktop
indonesian.UiStartup=Jalankan saat Windows mulai
indonesian.UiFolder=Folder
indonesian.UiChange=Ubah
indonesian.UiPick=Pilih lokasi pemasangan MuHae
indonesian.UiInstalling=Memasang MuHae
indonesian.UiUpdating=Memperbarui MuHae
indonesian.UiWait=Hanya sebentar.
indonesian.UiRestart=MuHae terbuka lagi setelah selesai.
indonesian.UiDone=MuHae siap dipakai
indonesian.UiDoneSub=Cari lagu lalu putar. Tidak perlu akun.
indonesian.UiOpen=Buka MuHae
indonesian.UiClose=Tutup
indonesian.UiRunning=MuHae sedang terbuka
indonesian.UiRunningSub=Setup akan menutupnya untuk melanjutkan.
indonesian.UiContinue=Tutup MuHae dan lanjutkan
indonesian.UiFailed=Tampilan Setup tidak bisa dibuat di PC ini. Buka lagi installernya, nanti tampilan standar yang dipakai.
indonesian.UiLicense=Versi %1  ·  Open source, Lisensi MIT

[Tasks]
Name: "desktopicon"; Description: "{cm:TaskDesktop}"; GroupDescription: "{cm:TaskGroupIcons}"
Name: "startup"; Description: "{cm:TaskStartup}"; GroupDescription: "{cm:TaskGroupStartup}"; Flags: unchecked

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "MuHae"; ValueData: """{app}\MuHae.exe"" --minimized"; Tasks: startup; Flags: uninsdeletevalue

[InstallDelete]
; Files that versions up to 0.3.0 shipped and MuHae does not use
Type: files; Name: "{app}\_internal\PIL\_avif*.pyd"
Type: files; Name: "{app}\_internal\PIL\_imagingcms*.pyd"

[Files]
; The setup window (drawn in [Code]): first in the archive, so it opens at once
Source: "ui\*"; Flags: dontcopy
Source: "..\LICENSE"; DestDir: "{app}"; DestName: "LICENSE.txt"; Flags: ignoreversion
Source: "..\dist\MuHae\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\MuHae.exe"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\MuHae.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\MuHae.exe"; Description: "{cm:RunApp}"; Flags: nowait postinstall skipifsilent
; Pembaruan senyap dari dalam aplikasi: buka lagi MuHae setelah selesai (RestartApplications tidak andal untuk aplikasi tanpa Restart Manager).
Filename: "{app}\MuHae.exe"; Flags: nowait runasoriginaluser; Check: WizardSilent

[Code]
{ ---- The setup window. Inno Setup still does all the work (files, shortcuts, uninstall entry, closing a running MuHae); its own pages are
  moved out of sight and this draws one borderless window in MuHae's style over them. Updates started inside MuHae (/SILENT) use the same window. }
type
  TView = (vSetup, vRunning, vBusy, vDone);
  TBtn = record
    B: TBitmapButton;
    Art, Text: String;
    X, Y, W, H, State: Integer;          { State: 0 normal, 1 under the mouse, -1 not drawn yet }
  end;
  TWinPoint = record X, Y: Longint; end;
  TWinRect = record L, T, R, B: Longint; end;

const
  UI_W = 440; UI_H = 520;
  C_BG = $1E1C1C; C_CARD = $2C2A2A; C_TX = $F7F5F5; C_MU = $9F9898; C_LINK = $816BFF;        { BGR }
  B_CLOSE = 0; B_MAIN = 1; B_SECOND = 2; B_DESK = 3; B_START = 4; B_DIR = 5; B_LICENSE = 6;

var
  Btns: array [0..6] of TBtn;
  Bg: TBitmapImage;
  Bar, Pct: TBitmapButton;              { windows of their own: a TBitmapImage would repaint the whole form 60 times a second }
  View: TView;
  Scale, TimerId, PctShown: Integer;
  Updating, Desk, Startup, Dragging, WasDown, Ready, Alive, Plain, Failed: Boolean;
  Shown, Target: Extended;
  OldVersion: String;

function GetDpiForSystem: Cardinal; external 'GetDpiForSystem@user32.dll stdcall setuponly';
function SetTimer(Wnd: HWND; Id, Ms, Fn: Longword): Longword; external 'SetTimer@user32.dll stdcall setuponly';
function KillTimer(Wnd: HWND; Id: Longword): Boolean; external 'KillTimer@user32.dll stdcall setuponly';
function GetCursorPos(var P: TWinPoint): Boolean; external 'GetCursorPos@user32.dll stdcall setuponly';
function WindowFromPoint(X, Y: Longint): HWND; external 'WindowFromPoint@user32.dll stdcall setuponly';
function GetWindowRect(Wnd: HWND; var R: TWinRect): Boolean; external 'GetWindowRect@user32.dll stdcall setuponly';
function GetAsyncKeyState(Key: Integer): Smallint; external 'GetAsyncKeyState@user32.dll stdcall setuponly';
function ReleaseCapture: Boolean; external 'ReleaseCapture@user32.dll stdcall setuponly';
function AddFontResourceEx(Name: String; Flags, Reserved: Longword): Integer; external 'AddFontResourceExW@gdi32.dll stdcall setuponly';
function BitBlt(Dest: Longword; X, Y, W, H: Integer; Src: Longword; SX, SY: Integer; Rop: Longword): Boolean; external 'BitBlt@gdi32.dll stdcall setuponly';
function RedrawWindow(Wnd: HWND; Rect, Region, Flags: Longword): Boolean; external 'RedrawWindow@user32.dll stdcall setuponly';
function RemoveFontResourceEx(Name: String; Flags, Reserved: Longword): Boolean; external 'RemoveFontResourceExW@gdi32.dll stdcall setuponly';
function DwmSetWindowAttribute(Wnd: HWND; Attr: Longword; var Value: Longword; Size: Longword): Longint; external 'DwmSetWindowAttribute@dwmapi.dll stdcall setuponly';

function S(V: Integer): Integer;
begin
  Result := V * Scale div 100;
end;

function UninstallKey: String;
begin
  Result := 'Software\Microsoft\Windows\CurrentVersion\Uninstall\' + ExpandConstant('{#emit SetupSetting("AppId")}') + '_is1';
end;

function Marker: String;
begin
  Result := ExpandConstant('{localappdata}\Temp\muhae-setup-ui');
end;

function InitializeSetup: Boolean;
begin
  Result := True;
  { The last start failed while drawing its window (the marker is still there), or /CLASSIC: use Inno Setup's own pages. }
  Plain := DeleteFile(Marker) or (Pos('/CLASSIC', Uppercase(GetCmdTail)) > 0);
end;

function Art(const Name: String): TPngImage;
begin
  Result := TPngImage.Create;
  Result.LoadFromFile(ExpandConstant('{tmp}\') + Name + '_' + IntToStr(Scale) + '.png');
end;

function Canvas(W, H, Color: Integer): TBitmap;
begin
  Result := TBitmap.Create;
  Result.Width := W;
  Result.Height := H;
  Result.Canvas.Brush.Color := Color;
  Result.Canvas.Pen.Color := Color;
  Result.Canvas.Rectangle(0, 0, W, H);
end;

{ Copies W pixels of a picture's full height, starting at SX, to X. }
procedure DrawPart(B: TBitmap; X, W, SX: Integer; const Name: String);
var P: TPngImage;
begin
  P := Art(Name);
  BitBlt(B.Canvas.Handle, X, 0, W, P.Height, P.Canvas.Handle, SX, 0, $CC0020);
  P.Free;
end;

procedure Draw(B: TBitmap; const Name: String);
begin
  DrawPart(B, 0, B.Width, 0, Name);
end;

{ Align: 0 left at X, 1 centred in the bitmap, 2 right edge at X. Y is the middle of the line. }
procedure Text(B: TBitmap; X, Y, Size: Integer; Bold: Boolean; Color, Align: Integer; const T: String);
begin
  B.Canvas.Brush.Style := bsClear;
  B.Canvas.Font.Name := 'MuHae Setup';
  B.Canvas.Font.Height := -S(Size);
  if Bold then B.Canvas.Font.Style := [fsBold] else B.Canvas.Font.Style := [];
  B.Canvas.Font.Color := Color;
  if Align = 1 then X := (B.Width - B.Canvas.TextWidth(T)) div 2;
  if Align = 2 then X := X - B.Canvas.TextWidth(T);
  B.Canvas.TextOut(X, Y - B.Canvas.TextHeight(T) div 2, T);
end;

procedure DrawBtn(I, State: Integer);
var M: TBitmap; Name: String; Color: Integer;
begin
  if Btns[I].State = State then Exit;
  Btns[I].State := State;
  Name := Btns[I].Art;
  if (State = 1) and (Name <> '') and (I <> B_DESK) and (I <> B_START) then Name := Name + '_h';
  Color := C_BG;
  if I = B_DIR then Color := C_CARD;
  M := Canvas(S(Btns[I].W), S(Btns[I].H), Color);
  if Name <> '' then Draw(M, Name);
  if I = B_MAIN then Text(M, 0, M.Height div 2, 15, True, $111111, 1, Btns[I].Text)
  else if I = B_SECOND then Text(M, 0, M.Height div 2, 15, True, C_TX, 1, Btns[I].Text)
  else if I = B_DIR then begin
    if State = 1 then Color := C_TX else Color := C_LINK;
    Text(M, M.Width, M.Height div 2, 13, True, Color, 2, Btns[I].Text);
  end else if I = B_LICENSE then begin
    if State = 1 then Color := C_TX else Color := C_MU;
    Text(M, 0, M.Height div 2, 12, False, Color, 1, Btns[I].Text);
  end;
  Btns[I].B.Bitmap := M;
  M.Free;
end;

procedure SetBtn(I: Integer; const ArtName, T: String; Visible: Boolean);
begin
  Btns[I].Art := ArtName;
  Btns[I].Text := T;
  Btns[I].State := -1;
  if T <> '' then Btns[I].B.Caption := T;
  DrawBtn(I, 0);
  Btns[I].B.Visible := Visible;
end;

procedure Place(I, X, Y: Integer);
begin
  Btns[I].X := X; Btns[I].Y := Y;
  Btns[I].B.SetBounds(S(X), S(Y), S(Btns[I].W), S(Btns[I].H));
end;

procedure ShowProgress;
var M: TBitmap; W, P: Integer;
begin
  W := S(320);
  M := Canvas(W, S(8), $3A3838);
  Draw(M, 'track');
  P := Round(W * Shown);
  if P >= S(8) then begin
    DrawPart(M, 0, P - S(4), 0, 'fill');
    DrawPart(M, P - S(4), S(4), W - S(4), 'fill');
  end;
  Bar.Bitmap := M;
  M.Free;
  P := Round(Shown * 100);
  if P <> PctShown then begin
    PctShown := P;
    M := Canvas(S(120), S(20), C_BG);
    Text(M, 0, M.Height div 2, 13, True, C_MU, 1, IntToStr(P) + '%');
    Pct.Bitmap := M;
    M.Free;
  end;
end;

procedure Toggle(I: Integer; Value: Boolean; const T: String);
begin
  if Value then SetBtn(I, 'on', '', View = vSetup) else SetBtn(I, 'off', '', View = vSetup);
  if Value then Btns[I].B.Caption := T + ': on' else Btns[I].B.Caption := T + ': off';
end;

procedure Show(V: TView);
var M: TBitmap; T, Sub: String; Path: String;
begin
  View := V;
  M := Canvas(S(UI_W), S(UI_H), C_BG);
  if V = vSetup then begin
    Draw(M, 'setup');
    if Updating then T := CustomMessage('UiTitleUpdate') else T := CustomMessage('UiTitleInstall');
    Sub := CustomMessage('UiTagline');
    if Updating and (OldVersion <> '') and (OldVersion <> '{#AppVer}') then Sub := FmtMessage(CustomMessage('UiFrom'), [OldVersion, '{#AppVer}']);
    Text(M, 0, S(172), 26, True, C_TX, 1, T);
    Text(M, 0, S(204), 13, False, C_MU, 1, Sub);
    Text(M, S(44), S(264), 14, False, C_TX, 0, CustomMessage('UiDesktop'));
    Text(M, S(44), S(312), 14, False, C_TX, 0, CustomMessage('UiStartup'));
    Text(M, S(44), S(360), 14, False, C_TX, 0, CustomMessage('UiFolder'));
    Path := WizardDirValue;
    M.Canvas.Font.Height := -S(13);
    if M.Canvas.TextWidth(Path) > S(212) then Path := MinimizePathName(Path, M.Canvas.Font, S(212));
    Text(M, S(332), S(360), 13, False, C_MU, 2, Path);
    if Updating then SetBtn(B_MAIN, 'primary', CustomMessage('UiUpdate'), True) else SetBtn(B_MAIN, 'primary', CustomMessage('UiInstall'), True);
    Place(B_MAIN, 28, 408);
  end else begin
    Draw(M, 'busy');
    if V = vBusy then begin
      if Updating then T := CustomMessage('UiUpdating') else T := CustomMessage('UiInstalling');
      if WizardSilent then Sub := CustomMessage('UiRestart') else Sub := CustomMessage('UiWait');
      SetBtn(B_MAIN, 'primary', '', False);
    end else if V = vRunning then begin
      T := CustomMessage('UiRunning'); Sub := CustomMessage('UiRunningSub');
      SetBtn(B_MAIN, 'primary', CustomMessage('UiContinue'), True);
    end else begin
      T := CustomMessage('UiDone'); Sub := CustomMessage('UiDoneSub');
      SetBtn(B_MAIN, 'primary', CustomMessage('UiOpen'), True);
    end;
    Text(M, 0, S(256), 24, True, C_TX, 1, T);
    Text(M, 0, S(288), 13, False, C_MU, 1, Sub);
    Place(B_MAIN, 28, 396);
  end;
  Bg.Bitmap := M;
  M.Free;
  Toggle(B_DESK, Desk, CustomMessage('UiDesktop'));
  Toggle(B_START, Startup, CustomMessage('UiStartup'));
  SetBtn(B_DIR, '', CustomMessage('UiChange'), V = vSetup);
  SetBtn(B_SECOND, 'second', CustomMessage('UiClose'), V = vDone);
  SetBtn(B_LICENSE, '', FmtMessage(CustomMessage('UiLicense'), ['{#AppVer}']), V = vSetup);
  SetBtn(B_CLOSE, 'close', '', not WizardSilent);
  Btns[B_CLOSE].B.Caption := CustomMessage('UiClose');
  Bar.Visible := V = vBusy;
  Pct.Visible := V = vBusy;
  if Btns[B_MAIN].B.Visible and WizardForm.Visible then WizardForm.ActiveControl := Btns[B_MAIN].B;
  RedrawWindow(WizardForm.Handle, 0, 0, $181);         { everything, children too, now: moved buttons were left half painted }
end;

procedure Finish(Open: Boolean);
begin
  if WizardForm.RunList.Items.Count > 0 then WizardForm.RunList.Checked[0] := Open;
  WizardForm.NextButton.OnClick(WizardForm.NextButton);
end;

procedure Clicked(Sender: TObject);
var I, rc: Integer; Dir: String;
begin
  I := TComponent(Sender).Tag;
  case I of
    B_CLOSE: if View = vDone then Finish(False) else WizardForm.CancelButton.OnClick(WizardForm.CancelButton);
    B_SECOND: Finish(False);
    B_LICENSE: ShellExec('open', 'https://github.com/fxra2heyj/MuHae/blob/main/LICENSE', '', '', SW_SHOW, ewNoWait, rc);
    B_DESK: begin Desk := not Desk; Toggle(I, Desk, CustomMessage('UiDesktop')); end;
    B_START: begin Startup := not Startup; Toggle(I, Startup, CustomMessage('UiStartup')); end;
    B_DIR: begin
      Dir := WizardDirValue;
      if BrowseForFolder(CustomMessage('UiPick'), Dir, True) then begin
        if CompareText(ExtractFileName(RemoveBackslashUnlessRoot(Dir)), '{#AppName}') <> 0 then Dir := AddBackslash(Dir) + '{#AppName}';
        WizardForm.DirEdit.Text := Dir;
        Show(vSetup);
      end;
    end;
    B_MAIN:
      if View = vDone then Finish(True)
      else begin
        if View = vSetup then begin
          if Desk then WizardSelectTasks('desktopicon') else WizardSelectTasks('!desktopicon');
          if Startup then WizardSelectTasks('startup') else begin
            WizardSelectTasks('!startup');
            RegDeleteValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Run', 'MuHae');
          end;
        end else if WizardForm.PreparingYesRadio.Visible then WizardForm.PreparingYesRadio.Checked := True;
        WizardForm.NextButton.OnClick(WizardForm.NextButton);
      end;
  end;
end;

{ 60 times a second: glide the progress bar, light up the button under the mouse, start a window drag. }
procedure Tick(A1, A2, A3, A4: Longword);
var P: TWinPoint; R: TWinRect; W: HWND; I: Integer; Down: Boolean;
begin
  if Dragging or not Ready or not WizardForm.Visible then Exit;
  if not Alive then begin
    Alive := True;
    DeleteFile(Marker);          { the window is up and running }
  end;
  if (View = vBusy) and (Shown < Target) then begin
    Shown := Shown + (Target - Shown) * 0.16;
    if Target - Shown < 0.002 then Shown := Target;
    ShowProgress;
  end;
  GetCursorPos(P);
  W := WindowFromPoint(P.X, P.Y);
  for I := 0 to 6 do
    if Btns[I].B.Visible then
      if W = Btns[I].B.Handle then DrawBtn(I, 1) else DrawBtn(I, 0);
  Down := GetAsyncKeyState(1) < 0;
  if Down and not WasDown and (W = WizardForm.Handle) then begin
    GetWindowRect(W, R);
    Dragging := True;
    ReleaseCapture;
    SendMessage(W, $112, $F012, 0);          { WM_SYSCOMMAND: Windows moves the window until the button is released }
    Dragging := False;
    Down := False;
  end;
  WasDown := Down;
end;

function Surface(X, Y, W, H: Integer): TBitmapButton;
begin
  Result := TBitmapButton.Create(WizardForm);
  Result.Parent := WizardForm;
  Result.SetBounds(S(X), S(Y), S(W), S(H));
  Result.TabStop := False;
  Result.Enabled := False;
end;

procedure Button(I, X, Y, W, H: Integer);
begin
  Btns[I].W := W; Btns[I].H := H; Btns[I].State := -1;
  Btns[I].B := TBitmapButton.Create(WizardForm);
  Btns[I].B.Parent := WizardForm;
  Btns[I].B.Tag := I;
  Btns[I].B.OnClick := @Clicked;
  Place(I, X, Y);
end;

procedure Away(C: TControl);
begin
  C.Left := -10000;
end;

procedure BuildWindow;
var Dpi: Integer; V: Longword;
begin
  Dpi := GetDpiForSystem * 100 div 96;
  if Dpi >= 200 then Scale := 200 else if Dpi >= 175 then Scale := 175 else if Dpi >= 150 then Scale := 150 else if Dpi >= 125 then Scale := 125 else Scale := 100;
  ExtractTemporaryFiles('*.ttf');                                      { all now: Setup cannot unpack these while it installs }
  ExtractTemporaryFiles('*_' + IntToStr(Scale) + '.png');
  AddFontResourceEx(ExpandConstant('{tmp}\regular.ttf'), $10, 0);      { FR_PRIVATE: only this program sees it }
  AddFontResourceEx(ExpandConstant('{tmp}\bold.ttf'), $10, 0);
  Updating := RegKeyExists(HKA, UninstallKey);
  if Updating then RegQueryStringValue(HKA, UninstallKey, 'DisplayVersion', OldVersion);

  WizardForm.Constraints.MinWidth := 0;
  WizardForm.Constraints.MinHeight := 0;
  WizardForm.BorderStyle := bsNone;
  WizardForm.Color := C_BG;
  WizardForm.ClientWidth := S(UI_W);
  WizardForm.ClientHeight := S(UI_H);
  WizardForm.Position := poScreenCenter;
  Away(WizardForm.OuterNotebook);
  Away(WizardForm.Bevel);
  Away(WizardForm.BackButton);
  Away(WizardForm.NextButton);
  Away(WizardForm.CancelButton);
  WizardForm.BackButton.TabStop := False;
  WizardForm.NextButton.TabStop := False;
  WizardForm.CancelButton.TabStop := False;
  V := 2;
  DwmSetWindowAttribute(WizardForm.Handle, 33, V, 4);                  { rounded corners and shadow on Windows 11 }
  V := $3C3A3A;
  DwmSetWindowAttribute(WizardForm.Handle, 34, V, 4);

  Bg := TBitmapImage.Create(WizardForm);
  Bg.Parent := WizardForm;
  Bg.SetBounds(0, 0, S(UI_W), S(UI_H));
  Bar := Surface(60, 336, 320, 8);
  Pct := Surface(160, 352, 120, 20);
  Button(B_MAIN, 28, 408, 384, 44);
  Button(B_SECOND, 28, 448, 384, 44);
  Button(B_DESK, 356, 252, 40, 24);
  Button(B_START, 356, 300, 40, 24);
  Button(B_DIR, 340, 348, 56, 24);
  Button(B_LICENSE, 80, 472, 280, 24);
  Button(B_CLOSE, 400, 12, 28, 28);
  Desk := True;
  PctShown := -1;
  ShowProgress;
  if WizardSilent then Show(vBusy) else Show(vSetup);
  Ready := True;
  TimerId := SetTimer(0, 0, 16, CreateCallback(@Tick));
end;

procedure InitializeWizard;
begin
  if Plain then Exit;
  SaveStringToFile(Marker, '', False);
  try
    BuildWindow;
  except
    Failed := True;
    Log('Setup window failed: ' + GetExceptionMessage);
    MsgBox(CustomMessage('UiFailed'), mbInformation, MB_OK);
    Abort;
  end;
end;

procedure DeinitializeSetup;
begin
  if not Plain and not Failed then DeleteFile(Marker);
  if TimerId <> 0 then KillTimer(0, TimerId);
  if Scale <> 0 then begin
    RemoveFontResourceEx(ExpandConstant('{tmp}\regular.ttf'), $10, 0);
    RemoveFontResourceEx(ExpandConstant('{tmp}\bold.ttf'), $10, 0);
  end;
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := not Plain and (PageID <> wpReady) and (PageID <> wpFinished);
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if Plain then Exit;
  if CurPageID = wpReady then begin
    Desk := WizardIsTaskSelected('desktopicon');
    Startup := WizardIsTaskSelected('startup') or RegValueExists(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Run', 'MuHae');       { also switched on inside MuHae }
    if not WizardSilent then Show(vSetup);
  end else if CurPageID = wpPreparing then begin
    if not WizardSilent then Show(vRunning);
  end else if CurPageID = wpInstalling then Show(vBusy)
  else if CurPageID = wpFinished then begin
    if not WizardSilent then Show(vDone);
  end;
end;

procedure CurInstallProgressChanged(CurProgress, MaxProgress: Integer);
begin
  if Plain then Exit;
  if MaxProgress > 0 then Target := CurProgress * 1.0 / MaxProgress;
  if (CurProgress = MaxProgress) and (Shown < 1) then begin
    Shown := 1;
    ShowProgress;
  end;
end;

procedure CancelButtonClick(CurPageID: Integer; var Cancel, Confirm: Boolean);
begin
  Confirm := Plain or (CurPageID = wpInstalling);         { nothing to lose before the installation starts }
end;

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
    if MsgBox(CustomMessage('NeedWebView2'), mbConfirmation, MB_YESNO) = IDYES then
      try
        f := ExpandConstant('{tmp}\MicrosoftEdgeWebview2Setup.exe');
        DownloadTemporaryFile('https://go.microsoft.com/fwlink/p/?LinkId=2124703', 'MicrosoftEdgeWebview2Setup.exe', '', nil);
        Exec(f, '/silent /install', '', SW_SHOW, ewWaitUntilTerminated, rc);
      except
        MsgBox(CustomMessage('WebView2Failed'), mbError, MB_OK);
      end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if (CurUninstallStep = usPostUninstall) and (not UninstallSilent()) then
    if MsgBox(CustomMessage('DeleteData'), mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      DelTree(ExpandConstant('{localappdata}\MuHae'), True, True, True);
end;
