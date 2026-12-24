; RiftLink Windows Desktop Companion Installer (Inno Setup 6)
#define MyAppName "RiftLink Desktop Bridge"
#define MyAppVersion "1.1.3"
#define MyAppPublisher "RiftLink"
#define MyAppExeName "riftlink-bridge-windows-x64.exe"

[Setup]
AppId={{8F3B4D2E-9C1A-4E6B-A72F-5D8E0C1B9A44}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\RiftLink
DefaultGroupName=RiftLink
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=..\dist\installer
OutputBaseFilename=RiftLink-Setup-Windows-x64
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"
Name: "startup"; Description: "Launch RiftLink automatically when Windows starts"; GroupDescription: "Startup"

[Files]
Source: "..\dist\bin\{#MyAppExeName}"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{group}\Uninstall {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon
Name: "{userstartup}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Parameters: "--headless"; Tasks: startup

[Run]
; Allow phones on the same Wi-Fi to reach RiftLink (single one-time admin prompt). Home Wi-Fi is
; often classified as a "Public" network by Windows, so the rule covers all profiles + port 47820.
Filename: "{cmd}"; Parameters: "/c ""netsh advfirewall firewall delete rule name=\""RiftLink Desktop Bridge\"" >nul 2>&1 & netsh advfirewall firewall add rule name=\""RiftLink Desktop Bridge\"" dir=in action=allow protocol=TCP localport=47820 enable=yes profile=any & netsh advfirewall firewall add rule name=\""RiftLink Desktop Bridge\"" dir=in action=allow program=\""{app}\{#MyAppExeName}\"" enable=yes profile=any"""; Flags: runhidden shellexec waituntilterminated skipifsilent; Verb: runas; StatusMsg: "Allowing RiftLink through Windows Firewall..."
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""RiftLink Desktop Bridge"""; Flags: runhidden shellexec waituntilterminated; Verb: runas; RunOnceId: "RemoveRiftLinkFirewallRule"
