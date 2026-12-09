#requires -Version 7.0
param(
    [switch]$StageOnly,
    [switch]$PackageExisting,
    [switch]$RenderPolicyOnly
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (([int][bool]$StageOnly + [int][bool]$PackageExisting + [int][bool]$RenderPolicyOnly) -gt 1) {
    throw 'Choose only one mode: -StageOnly, -PackageExisting or -RenderPolicyOnly.'
}
$projectRoot = Split-Path -Parent $PSScriptRoot
$manifest = Get-Content -LiteralPath (Join-Path $projectRoot 'manifest.json') -Raw | ConvertFrom-Json
if ($manifest.version -notmatch '^\d+\.\d+\.\d+(?:\.\d+)?$') { throw 'Invalid package version.' }
$name = "FaceScrap-v$($manifest.version)"
$releaseRoot = Join-Path $projectRoot 'releases'
$stage = Join-Path $releaseRoot $name
$archivePath = Join-Path $releaseRoot "$name.zip"

# Only runtime files, user documentation and required legal notices are shipped.
$files = @(
    'manifest.json', 'content.js', 'content-recovery.js', 'page-hook.js', 'service-worker.js',
    '_locales/en/messages.json', '_locales/es/messages.json',
    'icons/icon-16.png', 'icons/icon-48.png', 'icons/icon-128.png',
    'rules/referer-rules.json', 'offscreen/offscreen.html', 'offscreen/offscreen.js',
    'sidepanel/sidepanel.html', 'sidepanel/sidepanel.css', 'sidepanel/sidepanel.js',
    'sidepanel/fonts/OFL.txt', 'sidepanel/fonts/manrope-latin.woff2',
    'sidepanel/icons/check.svg', 'sidepanel/icons/chevron.svg', 'sidepanel/icons/download.svg',
    'sidepanel/icons/density.svg', 'sidepanel/icons/logo.svg', 'sidepanel/icons/search.svg',
    'sidepanel/icons/play.svg', 'sidepanel/icons/nav-settings.svg', 'sidepanel/icons/nav-saved.svg',
    'sidepanel/icons/nav-now.svg', 'sidepanel/icons/nav-library.svg',
    'LICENSE', 'README.md', 'CHANGELOG.md', 'THIRD_PARTY_NOTICES.md', 'PRIVACY.md', 'PRIVACY.html'
) | Sort-Object

function Get-Inventory([string]$Base) {
    @($files | ForEach-Object {
        $file = Get-Item -LiteralPath (Join-Path $Base $_)
        if ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Linked file is not permitted: $_" }
        [ordered]@{ path = $_; bytes = $file.Length; sha256 = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash }
    })
}

if (-not $PackageExisting) {
    if (-not $RenderPolicyOnly -and (Test-Path -LiteralPath $stage)) { throw "Stage exists; preserve it and use -PackageExisting after verification: $stage" }
    $policyBody = (ConvertFrom-Markdown -LiteralPath (Join-Path $projectRoot 'PRIVACY.md')).Html
    $policyHtml = @"
<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>FaceScrap — Privacy policy</title>
<style>
:root{color-scheme:light dark;font:16px/1.65 system-ui,sans-serif}body{margin:0 auto;padding:28px 20px;max-width:920px;overflow-wrap:anywhere}h1{font-size:1.75rem;line-height:1.3}h2{font-size:1.25rem;margin-top:2rem}table{width:100%;border-collapse:collapse;font-size:.9rem}th,td{border:1px solid #8886;text-align:left;vertical-align:top;padding:10px}th{background:#8882}a{color:LinkText}li{margin:.5rem 0}hr{margin:3rem 0;border:0;border-top:1px solid #8886}@media(max-width:480px){body{padding:20px 14px}table,tbody,thead,tr,th,td{display:block}thead{display:none}tr{margin:1rem 0}td{border-bottom:0}td:last-child{border-bottom:1px solid #8886}}
</style></head><body><main>
$policyBody
</main></body></html>
"@
    [IO.File]::WriteAllText((Join-Path $projectRoot 'PRIVACY.html'), $policyHtml, [Text.UTF8Encoding]::new($false))
    if ($RenderPolicyOnly) { return }
    $null = New-Item -ItemType Directory -Path $stage -Force
    foreach ($relative in $files) {
        $source = Join-Path $projectRoot $relative
        $destination = Join-Path $stage $relative
        $null = New-Item -ItemType Directory -Path (Split-Path -Parent $destination) -Force
        Copy-Item -LiteralPath $source -Destination $destination
    }
}

$inventory = Get-Inventory $stage
$sourceInventory = Get-Inventory $projectRoot
if (($inventory | ConvertTo-Json -Depth 4 -Compress) -cne ($sourceInventory | ConvertTo-Json -Depth 4 -Compress)) {
    throw 'Staged files differ from current sources; preserve this stage and make a new version.'
}
# Loading an unpacked extension may create a browser ruleset cache. It is never shipped.
$stagedNames = @(Get-ChildItem -LiteralPath $stage -File -Recurse | ForEach-Object { [IO.Path]::GetRelativePath($stage, $_.FullName).Replace('\', '/') } | Where-Object { -not $_.StartsWith('_metadata/', [StringComparison]::Ordinal) } | Sort-Object)
if (($stagedNames -join "`n") -cne ($files -join "`n")) { throw 'Unexpected staged contents.' }
foreach ($relative in ($files | Where-Object { $_ -like '*.json' })) {
    $null = Get-Content -LiteralPath (Join-Path $stage $relative) -Raw | ConvertFrom-Json
}
$declaredPaths = @($manifest.background.service_worker, $manifest.side_panel.default_path)
$declaredPaths += @($manifest.icons.PSObject.Properties | ForEach-Object Value)
$declaredPaths += @($manifest.declarative_net_request.rule_resources | ForEach-Object path)
if ($manifest.PSObject.Properties.Name -contains 'content_scripts') {
    foreach ($script in $manifest.content_scripts) {
        if ($script.PSObject.Properties.Name -contains 'js') { $declaredPaths += $script.js }
        if ($script.PSObject.Properties.Name -contains 'css') { $declaredPaths += $script.css }
    }
}
foreach ($relative in $declaredPaths) {
    if ($files -cnotcontains $relative) { throw "Manifest resource is outside the public file list: $relative" }
}
foreach ($locale in @('en', 'es')) {
    $messages = Get-Content -LiteralPath (Join-Path $stage "_locales/$locale/messages.json") -Raw | ConvertFrom-Json
    foreach ($match in [regex]::Matches(($manifest | ConvertTo-Json -Depth 20), '__MSG_([^_]+)__')) {
        if ($messages.PSObject.Properties.Name -cnotcontains $match.Groups[1].Value) { throw "Missing manifest translation: $locale/$($match.Groups[1].Value)" }
    }
    if ($messages.extensionDescription.message.Length -gt 132) { throw "Manifest description is too long: $locale" }
}
foreach ($relative in ($files | Where-Object { $_ -match '\.(?:html|css|md)$' })) {
    $sourceText = Get-Content -LiteralPath (Join-Path $stage $relative) -Raw
    $references = [regex]::Matches($sourceText, '(?:src|href)="([^"#]+)"|url\("([^"#]+)"\)|\]\(([^)#]+)\)')
    foreach ($match in $references) {
        $reference = @($match.Groups | Select-Object -Skip 1 | Where-Object Success | ForEach-Object Value)[0]
        if ($reference -match '^(?:https?:|data:|mailto:|#)') { continue }
        $target = [IO.Path]::GetFullPath((Join-Path (Split-Path -Parent (Join-Path $stage $relative)) $reference))
        if (-not $target.StartsWith($stage + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $target -PathType Leaf)) {
            throw "Unresolved local reference in ${relative}: $reference"
        }
    }
}
if ($StageOnly) {
    [pscustomobject]@{ stage = $stage; version = $manifest.version; files = $inventory.Count } | ConvertTo-Json
    return
}
foreach ($target in @($archivePath, (Join-Path $releaseRoot "$name.files.json"), (Join-Path $releaseRoot "$name.sha256.txt"))) {
    if (Test-Path -LiteralPath $target) { throw "Release output already exists: $target" }
}
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::Open($archivePath, [IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($relative in $files) {
        $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, (Join-Path $stage $relative), $relative, [IO.Compression.CompressionLevel]::Optimal)
    }
} finally { $archive.Dispose() }
$archive = [IO.Compression.ZipFile]::OpenRead($archivePath)
try {
    if ($archive.Entries.Count -ne $files.Count) { throw 'Archive entry count mismatch.' }
    foreach ($item in $inventory) {
        $entry = $archive.GetEntry($item.path)
        if ($null -eq $entry -or $entry.Length -ne $item.bytes) { throw "Archive mismatch: $($item.path)" }
        $stream = $entry.Open()
        try { $hash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($stream)) }
        finally { $stream.Dispose() }
        if ($hash -cne $item.sha256) { throw "Archive hash mismatch: $($item.path)" }
    }
} finally { $archive.Dispose() }
$zipHash = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash
[IO.File]::WriteAllText((Join-Path $releaseRoot "$name.files.json"), ($inventory | ConvertTo-Json -Depth 4), [Text.UTF8Encoding]::new($false))
[IO.File]::WriteAllText((Join-Path $releaseRoot "$name.sha256.txt"), "$zipHash  $name.zip`n", [Text.UTF8Encoding]::new($false))
[pscustomobject]@{ archive = $archivePath; bytes = (Get-Item -LiteralPath $archivePath).Length; files = $inventory.Count; sha256 = $zipHash } | ConvertTo-Json
