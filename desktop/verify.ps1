param([switch]$Browser, [string]$Executable)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$origin = 'http://127.0.0.1:17843'
$exe = if ($Executable) { $Executable } else { Join-Path $root 'output/EmberBudget.exe' }
$client = New-Object System.Net.WebClient
$hash = [System.Security.Cryptography.SHA256]::Create()
$process = Start-Process -FilePath $exe -ArgumentList '--verify' -WindowStyle Hidden -PassThru
try {
    for ($attempt = 0; $attempt -lt 50; $attempt++) {
        if ($process.HasExited) { throw 'The packaged server exited before verification.' }
        try {
            if ($client.DownloadString("$origin/__ember_desktop_health") -eq 'EmberBudgetDesktop/1') { break }
        } catch { Start-Sleep -Milliseconds 100 }
    }
    foreach ($asset in (Get-Content -LiteralPath (Join-Path $root 'assets.json') -Raw | ConvertFrom-Json)) {
        $expected = $hash.ComputeHash([IO.File]::ReadAllBytes((Join-Path $root $asset)))
        if ($asset -eq 'devices.mjs') {
            $source = [IO.File]::ReadAllText((Join-Path $root $asset))
            $expected = $hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($source.Replace("const endpoint = '/sync';", "const endpoint = 'https://ember-budget.pages.dev/sync';")))
        }
        $actual = $hash.ComputeHash($client.DownloadData("$origin/$asset"))
        if ([Convert]::ToBase64String($expected) -ne [Convert]::ToBase64String($actual)) {
            throw "The packaged copy of $asset differs from the release."
        }
    }
    $index = $client.DownloadString("$origin/")
    if (-not $index.Contains('Ember Budget') -or $client.ResponseHeaders['Content-Type'] -notmatch 'text/html') {
        throw 'The desktop landing page did not open as HTML.'
    }
    if ($client.ResponseHeaders['Content-Security-Policy'] -notmatch "frame-ancestors 'none'" -or $client.ResponseHeaders['Referrer-Policy'] -ne 'no-referrer' -or $client.ResponseHeaders['Permissions-Policy'] -notmatch 'camera=') { throw 'Windows security headers missing.' }
    if ($Browser) {
        $previous = $env:EMBER_PROOF_URL
        try {
            $env:EMBER_PROOF_URL = "$origin/"
            & node (Join-Path $root 'scripts/lock-proof.mjs')
            if ($LASTEXITCODE -ne 0) { throw 'Windows encryption checks failed.' }
            & node (Join-Path $root 'scripts/statement-journey.mjs')
            if ($LASTEXITCODE -ne 0) { throw 'Windows browser workflow failed.' }
        } finally { $env:EMBER_PROOF_URL = $previous }
    }
    Write-Host 'Windows executable serves the verified release assets on loopback.'
} finally {
    $client.Dispose()
    $hash.Dispose()
    if (-not $process.HasExited) { Stop-Process -Id $process.Id }
}
