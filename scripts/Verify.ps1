#requires -Version 7.0
# Runs syntax, manifest and unit checks, then the browser and MP4 runners whose tools are available.
param([switch]$Release)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
$results = [ordered]@{}
function Invoke-Step([string]$Name, [scriptblock]$Body) {
    Write-Host "`n== $Name" -ForegroundColor Cyan
    try { & $Body; if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) { throw "exit $LASTEXITCODE" }; $results[$Name] = 'OK' }
    catch { $results[$Name] = "FAILED: $_" }
}
function Skip([string]$Name, [string]$Why) { $results[$Name] = "skipped ($Why)" }
try {
    $run = Get-Date -Format 'yyyyMMdd-HHmmss'
    $bundles = @('content.js', 'content-recovery.js', 'page-hook.js', 'service-worker.js', 'offscreen/offscreen.js', 'sidepanel/sidepanel.js')
    Invoke-Step 'Syntax' { foreach ($f in $bundles) { node --check $f; if ($LASTEXITCODE) { throw $f } } }
    Invoke-Step 'Manifest' { $null = Get-Content manifest.json -Raw | ConvertFrom-Json }
    Invoke-Step 'Unit tests' { node --test (Get-ChildItem tests -Filter '*.test.cjs' -File).FullName }

    $ffmpeg = $env:FACESCRAP_FFMPEG ?? (Get-Command ffmpeg -ErrorAction SilentlyContinue)?.Source
    if ($ffmpeg) {
        foreach ($r in @(@('remux-interop', 'FACESCRAP_REMUX_RUN'), @('remux-preservation', 'FACESCRAP_PRESERVATION_RUN'), @('remux-timeline', 'FACESCRAP_TIMELINE_RUN'))) {
            Set-Item "env:$($r[1])" "verify-$run"
            Invoke-Step "MP4 combining: $($r[0])" { node "tests/$($r[0]).cjs" }
        }
    } else { Skip 'MP4 combining' 'no FFmpeg on PATH or FACESCRAP_FFMPEG' }

    if ($env:FACESCRAP_PLAYWRIGHT -and $env:FACESCRAP_CHROME) {
        $env:FACESCRAP_SECTION_RUN = "verify-$run"; $env:FACESCRAP_UI_RUN = "verify-$run"
        Invoke-Step 'Browser: smoke' { node tests/browser-smoke.cjs }
        Invoke-Step 'Browser: sections' { node tests/sections-browser.cjs }
        Invoke-Step 'Browser: panel' { node tests/ui-browser.cjs }
        if ($ffmpeg) {
            $env:FACESCRAP_PLAYBACK_RUN = "verify-$run"
            Invoke-Step 'Browser: playback' { node tests/now-playback-browser.cjs }
        } else { Skip 'Browser: playback' 'no FFmpeg on PATH or FACESCRAP_FFMPEG' }
    } else { Skip 'Browser' 'FACESCRAP_PLAYWRIGHT / FACESCRAP_CHROME not set' }

    if ($Release) {
        if ($results.Values -match '^FAILED') { Skip 'Package' 'earlier steps failed' }
        else { Invoke-Step 'Package' { ./scripts/Build-Release.ps1 -StageOnly; ./scripts/Build-Release.ps1 -PackageExisting } }
    }
} finally { Pop-Location }

Write-Host "`n== Summary" -ForegroundColor Cyan
$results.GetEnumerator() | ForEach-Object { Write-Host ("{0,-32} {1}" -f $_.Key, $_.Value) }
if ($results.Values -match '^FAILED') { exit 1 }
