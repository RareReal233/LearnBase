; LearnBase Windows 安装包脚本（Inno Setup 6）
; 构建前请运行 scripts\build-installer.ps1，生成 dist\win-unpacked 后再用 ISCC 编译本文件。

#define MyAppName "LearnBase"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "RareReal233"
#define MyAppURL "https://github.com/RareReal233/LearnBase"
#define MyAppExeName "LearnBase.cmd"

[Setup]
AppId={{8F4D2A61-3C7B-4E9A-9D25-6B1F0C8E7A34}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}/issues
AppUpdatesURL={#MyAppURL}/releases
VersionInfoVersion={#MyAppVersion}
VersionInfoDescription=LearnBase 本地学习工作台安装程序
DefaultDirName={localappdata}\Programs\LearnBase
DefaultGroupName=LearnBase
DisableProgramGroupPage=yes
DisableWelcomePage=no
LicenseFile=..\LICENSE
OutputDir=..\dist
OutputBaseFilename=LearnBase-Setup-{#MyAppVersion}
SetupIconFile=..\assets\icon\learnbase.ico
UninstallDisplayIcon={app}\learnbase.ico
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=no
DirExistsWarning=no
SetupLogging=yes

[Languages]
Name: "chinesesimplified"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"

[Tasks]
Name: "desktopicon"; Description: "创建桌面快捷方式"; GroupDescription: "附加任务："

[Files]
Source: "..\dist\win-unpacked\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\LearnBase"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; IconFilename: "{app}\learnbase.ico"; Comment: "启动 LearnBase 本地学习工作台"
Name: "{group}\学习数据目录"; Filename: "{app}\data"; Comment: "打开 LearnBase 本地数据目录（数据库、原文件与备份）"
Name: "{group}\卸载 LearnBase"; Filename: "{uninstallexe}"
Name: "{autodesktop}\LearnBase"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; IconFilename: "{app}\learnbase.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "立即启动 LearnBase"; Flags: nowait postinstall skipifsilent shellexec

[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
begin
  // 安装前关闭正在运行的 LearnBase 控制台窗口及其子进程，避免覆盖占用中的文件
  Exec(ExpandConstant('{cmd}'), '/c taskkill /F /T /FI "WINDOWTITLE eq LearnBase" >nul 2>&1 & taskkill /F /T /IM LearnBase.exe >nul 2>&1', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Result := '';
end;

function InitializeUninstall(): Boolean;
var
  ResultCode: Integer;
begin
  // 卸载前同样关闭正在运行的 LearnBase
  Exec(ExpandConstant('{cmd}'), '/c taskkill /F /T /FI "WINDOWTITLE eq LearnBase" >nul 2>&1 & taskkill /F /T /IM LearnBase.exe >nul 2>&1', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Result := True;
end;
