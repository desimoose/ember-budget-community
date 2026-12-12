$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$setup = Join-Path $root 'output/EmberBudgetSetup.exe'
if (!(Test-Path $setup)) { throw 'Windows installer missing.' }
$installDir = Join-Path $root ('output/installation-' + [guid]::NewGuid())
$app = Join-Path $installDir 'EmberBudget.exe'
$registry = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\EmberBudgetDesktop_is1'
$shortcuts = @(
  (Join-Path ([Environment]::GetFolderPath('Programs')) 'Ember Budget.lnk'),
  (Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Ember Budget.lnk')
)
foreach ($path in @($registry) + $shortcuts) {
  if (Test-Path -LiteralPath $path) { throw "Existing installation detected at $path. Use a clean test account." }
}
function Invoke-SetupProcess($file, $parameters) {
  $result = Start-Process -FilePath $file -ArgumentList $parameters -PassThru -Wait -WindowStyle Hidden
  if ($result.ExitCode -ne 0) { throw "Setup exited with code $($result.ExitCode)" }
}
try {
  foreach ($stage in @('Install','Upgrade')) {
    Invoke-SetupProcess $setup ('/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /TASKS="desktopicon" /DIR="' + $installDir + '"')
    if (!(Test-Path $registry)) { throw 'Missing uninstall registration.' }
    if ((Get-FileHash $app).Hash -ne (Get-FileHash (Join-Path $root 'output/EmberBudget.exe')).Hash) { throw 'Installed binary mismatch.' }
    $shell = New-Object -ComObject WScript.Shell
    foreach ($link in $shortcuts) {
      if ($shell.CreateShortcut($link).TargetPath -ne $app) { throw "Invalid shortcut $link" }
    }
    Write-Host "$stage passed, verified binary and shortcuts."
  }
  & (Join-Path $PSScriptRoot 'verify.ps1') -Executable $app -Browser
} finally {
  $uninstaller = Join-Path $installDir 'unins000.exe'
  if (Test-Path $uninstaller) { Invoke-SetupProcess $uninstaller '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART' }
}
foreach ($path in @($registry,$app) + $shortcuts) {
  if (Test-Path -LiteralPath $path) { throw "Uninstall left $path" }
}
Write-Host 'Uninstall passed.'
