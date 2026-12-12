param([string]$Compiler)
$ErrorActionPreference = 'Stop'
if (!$Compiler) {
  $Compiler = @(
    (Join-Path $env:LOCALAPPDATA 'Programs/Inno Setup 6/ISCC.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6/ISCC.exe')
  ) | Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (!$Compiler) { throw 'Install Inno Setup 6 to build the Windows installer.' }
& (Join-Path $PSScriptRoot 'build.ps1')
& $Compiler /Qp (Join-Path $PSScriptRoot 'Ember.iss')
if ($LASTEXITCODE) { throw 'Failed to compile Ember Budget Setup.' }
