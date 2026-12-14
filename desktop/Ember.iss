[Setup]
AppId=EmberBudgetDesktop
AppName=Ember Budget
AppVersion=2.1.0
AppPublisher=Ember Budget
VersionInfoVersion=2.1.0.0
VersionInfoProductVersion=2.1.0
DefaultDirName={localappdata}\Programs\Ember Budget
PrivilegesRequired=lowest
DisableProgramGroupPage=yes
DisableDirPage=yes
OutputDir=..\output
OutputBaseFilename=EmberBudgetSetup
SetupIconFile=..\output\Ember.ico
UninstallDisplayIcon={app}\EmberBudget.exe
WizardStyle=modern
AppMutex=Local\EmberBudgetDesktop
CloseApplications=no
Compression=lzma2
SolidCompression=yes

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"

[Files]
Source: "..\vendor\crypto-license.txt"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\site\community-license.txt"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\inter-license.txt"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\output\EmberBudget.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{userprograms}\Ember Budget"; Filename: "{app}\EmberBudget.exe"
Name: "{userdesktop}\Ember Budget"; Filename: "{app}\EmberBudget.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\EmberBudget.exe"; Description: "Open Ember Budget"; Flags: nowait postinstall skipifsilent
