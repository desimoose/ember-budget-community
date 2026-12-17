$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $framework)) { $framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
if (-not (Test-Path -LiteralPath $framework)) { throw 'The .NET Framework C# compiler was not found.' }
$outDir = Join-Path $root 'output'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$assets = Get-Content -Raw -LiteralPath (Join-Path $root 'assets.json') | ConvertFrom-Json
$args = @('/nologo','/target:winexe','/optimize+',('/out:' + (Join-Path $outDir 'EmberBudget.exe')),'/reference:System.dll','/reference:System.Core.dll','/reference:System.Drawing.dll','/reference:System.Windows.Forms.dll')
$args += Join-Path $PSScriptRoot 'Launcher.cs'
foreach ($asset in $assets) {
  $file = Join-Path $root $asset
  if (-not (Test-Path -LiteralPath $file)) { throw "Missing whitelisted asset: $asset" }
  if ($asset -eq 'devices.mjs') {
    # Only the packaged client needs a cross-origin sync destination.
    $source = [IO.File]::ReadAllText($file)
    $marker = "const endpoint = '/sync';"
    if (-not $source.Contains($marker)) { throw 'Missing desktop sync endpoint marker' }
    $file = Join-Path $outDir 'devices.desktop.mjs'
    [IO.File]::WriteAllText($file, $source.Replace($marker, "const endpoint = 'https://ember-budget.pages.dev/sync';"))
  }
  $logical = 'EmberBudget.assets/' + $asset
  $args += '/resource:' + $file + ',' + $logical
}
# Wrap the original PNG in an ICO directory without resampling the artwork.
$png = [IO.File]::ReadAllBytes((Join-Path $root 'icon-192.png'))
$icon = Join-Path $outDir 'Ember.ico'
$header = [byte[]](0,0,1,0,1,0,192,192,0,0,1,0,32,0)
[IO.File]::WriteAllBytes($icon, [byte[]]($header + [BitConverter]::GetBytes($png.Length) + [BitConverter]::GetBytes(22) + $png))
$args += '/win32icon:' + $icon
& $framework @args
if ($LASTEXITCODE -ne 0) { throw "csc exited with code $LASTEXITCODE" }
Write-Host "Built $(Join-Path $outDir 'EmberBudget.exe')"
