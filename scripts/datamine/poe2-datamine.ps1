<#
.SYNOPSIS
  Exports a few tables from an installed Path of Exile 2 to JSON, on the owner's own machine.

.DESCRIPTION
  Uses the open source tool pathofexile-dat (SnosMe/poe-dat-viewer, schema from poe-tool-dev/dat-schema).
  The output is game data: it stays on this machine, outside the repository and outside the app.
  The planner's campaign and skill fact files are written from it by hand, in own words, with the
  game version as their source (CLAUDE.md, "Hard rules").

  Reads a Steam or Epic install (folder Bundles2). A standalone install keeps its data in Content.ggpk,
  which the tool does not read: pass -Patch <version> instead, then the tool downloads the bundles it
  needs from GGG's patch server (patch-poe2.poecdn.com).

  Windows PowerShell 5.1 or PowerShell 7. Runs pathofexile-dat with Bun when it is on the PATH
  (winget install Oven-sh.Bun), else with Node.js 22 or newer.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\poe2-datamine.ps1
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\poe2-datamine.ps1 -GameDir "D:\Games\Path of Exile 2"
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\poe2-datamine.ps1 -Patch 4.4.0.1
#>
[CmdletBinding()]
param(
  # Game folder that holds Bundles2\_.index.bin. Found in the Steam libraries when left out.
  [string]$GameDir = "",
  # Game version to download from GGG's patch server instead of reading an install.
  [string]$Patch = "",
  # Where the results go. A new folder with the date and time is made under it.
  [string]$OutRoot = (Join-Path $HOME "poe2-datamine"),
  # Version of pathofexile-dat. "latest" follows the schema updates on launch day; the manifest names the exact one.
  [string]$ToolVersion = "latest",
  # Tables and columns to export (JSON). Empty means tables.json next to this script.
  [string]$TablesFile = "",
  # Folder with pob-files.txt and pob-regex.txt (made by pob-file-lists.mjs from a PoB2 clone). When given, the
  # raw files Path of Building 2's own exporter reads are extracted too, with zao/ooz bun_extract_file, into
  # <work>\pob-raw. Needs an install (Bundles2), not -Patch.
  [string]$PobLists = "",
  # Skip pathofexile-dat and only extract the raw files for PoB2's exporter.
  [switch]$PobOnly
)

Set-StrictMode -Version 3
$ErrorActionPreference = "Stop"
# Windows PowerShell 5.1 leaves $PSScriptRoot empty in parameter defaults, so the default is set here.
if (-not $TablesFile) { $TablesFile = Join-Path $PSScriptRoot "tables.json" }

function Stop-With([string]$message) {
  Write-Host ""
  Write-Host $message -ForegroundColor Red
  exit 1
}

function Find-SteamGame {
  $steam = $null
  foreach ($key in @("HKCU:\Software\Valve\Steam", "HKLM:\SOFTWARE\WOW6432Node\Valve\Steam")) {
    $item = Get-ItemProperty -Path $key -ErrorAction SilentlyContinue
    if ($null -ne $item) {
      foreach ($name in @("SteamPath", "InstallPath")) {
        if ($item.PSObject.Properties.Name -contains $name) { $steam = $item.$name; break }
      }
    }
    if ($steam) { break }
  }
  $libraries = @()
  if ($steam) {
    $libraries += $steam
    $vdf = Join-Path $steam "steamapps\libraryfolders.vdf"
    if (Test-Path $vdf) {
      foreach ($line in Get-Content $vdf) {
        if ($line -match '"path"\s+"([^"]+)"') { $libraries += ($Matches[1] -replace '\\\\', '\') }
      }
    }
  }
  $candidates = @()
  foreach ($lib in $libraries) { $candidates += (Join-Path $lib "steamapps\common\Path of Exile 2") }
  $candidates += @(
    "C:\Program Files\Epic Games\PathOfExile2",
    "C:\Program Files (x86)\Grinding Gear Games\Path of Exile 2"
  )
  foreach ($dir in $candidates) {
    if (Test-Path (Join-Path $dir "Bundles2\_.index.bin")) { return $dir }
  }
  return $null
}

# 1. Runtime: Bun when it is there (bunx --bun), else Node.js 22 (npx) (not needed with -PobOnly)
if (-not $PobOnly) {
  $bun = Get-Command bun -ErrorAction SilentlyContinue
  $npx = Get-Command npx.cmd -ErrorAction SilentlyContinue
  if ($null -ne $bun) {
    $runtime = "bun " + (& $bun.Source --version).Trim()
    $runner = $bun.Source
    $runnerArgs = @("x", "--bun")
  } elseif ($null -ne $npx) {
    $nodeVersion = (& node --version).Trim()
    if ([int]($nodeVersion.TrimStart("v").Split(".")[0]) -lt 22) { Stop-With "Node.js $nodeVersion is too old; pathofexile-dat needs 22 or newer." }
    $runtime = "node $nodeVersion"
    $runner = $npx.Source
    $runnerArgs = @("--yes")
  } else {
    Stop-With "Neither Bun nor Node.js was found. Install one: winget install Oven-sh.Bun (or OpenJS.NodeJS.LTS), then open a new window."
  }
  # The exact version is resolved once and named in the manifest, so a result can be made again.
  try {
    $toolExact = (Invoke-RestMethod -UseBasicParsing "https://registry.npmjs.org/pathofexile-dat/$ToolVersion").version
  } catch { $toolExact = $null }
  if (-not $toolExact) { Stop-With "The npm registry did not answer for pathofexile-dat@$ToolVersion (no network?)." }
}

# 2. Source: an install or a patch version
if ($Patch -and $GameDir) { Stop-With "Pass either -GameDir or -Patch, not both." }
if (-not $Patch) {
  if (-not $GameDir) { $GameDir = Find-SteamGame }
  if (-not $GameDir) {
    Stop-With ("No install with Bundles2\_.index.bin found. Pass -GameDir `"<folder>`". " +
      "A standalone install (Content.ggpk) cannot be read: pass -Patch <version> instead.")
  }
  $GameDir = (Resolve-Path $GameDir).Path
  if (-not (Test-Path (Join-Path $GameDir "Bundles2\_.index.bin"))) {
    if (Test-Path (Join-Path $GameDir "Content.ggpk")) {
      Stop-With "This is a standalone install (Content.ggpk); the tool reads only Bundles2. Use -Patch <version>."
    }
    Stop-With "$GameDir holds no Bundles2\_.index.bin."
  }
}
if ($Patch -and $Patch -notmatch '^4\.\d+\.\d+(\.\d+)?$') { Stop-With "-Patch must look like 4.4.0.1 (Path of Exile 2 versions start with 4)." }
if ($PobOnly -and -not $PobLists) { Stop-With "-PobOnly needs -PobLists <folder>." }
if ($PobLists) {
  if ($Patch) { Stop-With "-PobLists reads an install; bun_extract_file cannot read GGG's patch server." }
  foreach ($name in @("pob-files.txt", "pob-regex.txt")) {
    if (-not (Test-Path (Join-Path $PobLists $name))) { Stop-With "$name not found in $PobLists (make it with pob-file-lists.mjs)." }
  }
  $PobLists = (Resolve-Path $PobLists).Path
}

# Raw files for Path of Building 2's exporter (zao/ooz, pinned release, checked by SHA-256)
$OozVersion = "v0.2.4"
$OozZipSha256 = "e6d7e728a8b02d2203a80f41bdf8f13c524afda2d393773930b8dfc0afd94af4"
function Export-PobRaw([string]$work) {
  $oozDir = Join-Path $OutRoot "ooz-$OozVersion"
  $extractor = Join-Path $oozDir "bun_extract_file.exe"
  if (-not (Test-Path $extractor)) {
    $zip = Join-Path $OutRoot "ooz-$OozVersion.zip"
    $url = "https://github.com/zao/ooz/releases/download/$OozVersion/bun-$($OozVersion.TrimStart('v'))-x64-Release.zip"
    Write-Host "Downloading $url ..."
    $ProgressPreference = "SilentlyContinue"
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $zip
    $hash = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
    if ($hash -ne $OozZipSha256) { Remove-Item $zip; Stop-With "ooz $OozVersion has another SHA-256 than expected ($hash); not used." }
    Expand-Archive -Force -Path $zip -DestinationPath $oozDir
  }
  $raw = Join-Path $work "pob-raw"
  New-Item -ItemType Directory -Force -Path $raw | Out-Null
  $logs = @()
  # The extractor writes its progress to stderr; Windows PowerShell 5.1 would stop on that, so cmd runs it.
  foreach ($part in @(@{ list = "pob-files.txt"; flag = "" }, @{ list = "pob-regex.txt"; flag = "--regex " })) {
    $log = Join-Path $work ("ooz-" + [IO.Path]::GetFileNameWithoutExtension($part.list) + ".log")
    $listPath = Join-Path $PobLists $part.list
    cmd /c "cd /d `"$raw`" && `"$extractor`" extract-files $($part.flag)`"$GameDir`" . < `"$listPath`" > `"$log`" 2>&1"
    if ($LASTEXITCODE -ne 0) { Stop-With "bun_extract_file stopped (exit $LASTEXITCODE), see $log." }
    # [string]: Get-Content adds PSPath and other properties that ConvertTo-Json would write out.
    $logs += [string](Get-Content $log -Tail 1)
  }
  $count = @(Get-ChildItem -Recurse -File $raw).Count
  if ($count -eq 0) { Stop-With "bun_extract_file extracted nothing, see the ooz logs in $work." }
  return [ordered]@{ tool = "zao/ooz $OozVersion bun_extract_file"; folder = "pob-raw"; files = $count; log = $logs }
}

if ($PobOnly) {
  $work = Join-Path $OutRoot (Get-Date -Format "yyyy-MM-dd_HHmm")
  New-Item -ItemType Directory -Force -Path $work | Out-Null
  $pob = Export-PobRaw $work
  $manifest = [ordered]@{ made = (Get-Date).ToString("s"); source = "install"; pob = $pob }
  [System.IO.File]::WriteAllText((Join-Path $work "manifest.json"), ($manifest | ConvertTo-Json -Depth 5), (New-Object System.Text.UTF8Encoding $false))
  Write-Host ""
  Write-Host "Done. Raw files for PoB2's exporter: $(Join-Path $work 'pob-raw') ($($pob.files) files)" -ForegroundColor Green
  Write-Host "This is game data: keep it out of the repository."
  exit 0
}

# 3. Tables
if (-not (Test-Path $TablesFile)) { Stop-With "Tables file not found: $TablesFile" }
$tablesText = Get-Content $TablesFile -Raw -Encoding UTF8
# Assigned before @(): Windows PowerShell 5.1 sends a JSON array down a pipeline as one object.
$parsedTables = ConvertFrom-Json $tablesText
$tables = @($parsedTables)
if ($tables.Count -eq 0) { Stop-With "$TablesFile names no table." }

# 4. Working folder
$stamp = Get-Date -Format "yyyy-MM-dd_HHmm"
$work = Join-Path $OutRoot $stamp
New-Item -ItemType Directory -Force -Path $work | Out-Null

# pathofexile-dat takes the PoE2 schema only when the path contains "Path of Exile 2" (an Epic folder does not),
# so it reads the game through a junction of that name. The junction is removed afterwards, never its target.
$junction = $null
if ($Patch) {
  $sourceLine = '"patch": ' + (ConvertTo-Json $Patch)
} else {
  $junction = Join-Path $work "Path of Exile 2"
  New-Item -ItemType Junction -Path $junction -Target $GameDir | Out-Null
  $sourceLine = '"steam": ' + (ConvertTo-Json $junction)
}
# The table list goes in as written: Windows PowerShell 5.1 would turn an array read by ConvertFrom-Json
# into {"value": [...], "Count": n}, and the tool then exports nothing without an error.
$configJson = "{`n  $sourceLine,`n  `"translations`": [`"English`"],`n  `"tables`": $($tablesText.Trim())`n}`n"
[System.IO.File]::WriteAllText((Join-Path $work "config.json"), $configJson, (New-Object System.Text.UTF8Encoding $false))

# 5. Export
Write-Host "Exporting to $work ..."
Push-Location $work
try {
  & $runner @runnerArgs "pathofexile-dat@$toolExact"
  $exitCode = $LASTEXITCODE
} finally {
  Pop-Location
  if ($junction -and (Test-Path $junction)) { [System.IO.Directory]::Delete($junction) }
}
if ($exitCode -ne 0) {
  Stop-With ("pathofexile-dat stopped (exit $exitCode). On launch day the schema may not know the new files yet: " +
    "wait for an update of poe-tool-dev/dat-schema and run again. A wrong column name in tables.json stops it too.")
}

# 6. Manifest and summary
$outDir = Join-Path $work "tables\English"
# The tool can end with exit 0 and no file (a config it did not understand), so every table is checked.
$missing = @($tables | Where-Object { -not (Test-Path (Join-Path $outDir ($_.name + ".json"))) } | ForEach-Object { $_.name })
if ($missing.Count -gt 0) { Stop-With ("pathofexile-dat wrote no file for: " + ($missing -join ", ") + ". See its output above.") }
$files = @(Get-ChildItem -Path $outDir -Filter *.json)
$manifest = [ordered]@{
  made = (Get-Date).ToString("s")
  source = $(if ($Patch) { "patch $Patch (patch-poe2.poecdn.com)" } else { "install" })
  tool = "pathofexile-dat@$toolExact"
  runtime = $runtime
  files = @($files | ForEach-Object { [ordered]@{ name = $_.Name; sha256 = (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower() } })
}
if ($PobLists) { $manifest.pob = Export-PobRaw $work }
[System.IO.File]::WriteAllText((Join-Path $work "manifest.json"), ($manifest | ConvertTo-Json -Depth 5), (New-Object System.Text.UTF8Encoding $false))

$summary = New-Object System.Collections.Generic.List[string]
$summary.Add("Path of Exile 2 data export, $($manifest.made), $($manifest.source)")
$areasFile = Join-Path $outDir "WorldAreas.json"
if (Test-Path $areasFile) {
  $areas = Get-Content $areasFile -Raw -Encoding UTF8 | ConvertFrom-Json
  $summary.Add("")
  # Grouped by the id (G<n>_ an act, P<n>_ an interlude in 0.5): the column Act also puts test and endgame areas
  # in act 1. Checked on 0.5.5: the highest levels per group equal the campaign facts of 0.5.5.
  $summary.Add("Area levels per campaign group, by area id (towns, hideouts and level 0 left out):")
  $areas | Where-Object { $_.Id -match '^[A-Z]\d+_' -and -not $_.IsTown -and -not $_.IsHideout -and $_.AreaLevel -gt 0 } |
    Group-Object { ($_.Id -split '_')[0] } | Sort-Object { $_.Name.Substring(0, 1) }, { [int]$_.Name.Substring(1) } | ForEach-Object {
      $levels = $_.Group | Measure-Object AreaLevel -Minimum -Maximum
      $acts = ($_.Group | Select-Object -ExpandProperty Act -Unique) -join ","
      $summary.Add(("  {0}: levels {1} to {2}, {3} areas, column Act {4}" -f $_.Name, $levels.Minimum, $levels.Maximum, $levels.Count, $acts))
    }
  $actsFile = Join-Path $outDir "Acts.json"
  if (Test-Path $actsFile) {
    $actRows = Get-Content $actsFile -Raw -Encoding UTF8 | ConvertFrom-Json
    $summary.Add("")
    $summary.Add("Acts table:")
    $actRows | ForEach-Object { $summary.Add(("  {0} | number {1} | endgame {2}" -f $_.Id, $_.ActNumber, $_.IsEndGame)) }
  }
  $summary.Add("")
  $summary.Add("Areas whose id or name speaks of a trial or an ascendancy:")
  $areas | Where-Object { "$($_.Id) $($_.Name)" -match 'Trial|Sekhema|Chaos|Ascend|Labyrinth' -and -not $_.IsHideout } |
    Group-Object Name | ForEach-Object {
      $first = $_.Group[0]
      $summary.Add(("  {0} | {1} | act {2} | level {3} | {4} areas" -f $first.Id, $_.Name, $first.Act, $first.AreaLevel, $_.Count))
    }
}
$socketsFile = Join-Path $outDir "GrantedSkillSocketNumbers.json"
if (Test-Path $socketsFile) {
  $summary.Add("")
  $summary.Add("Support sockets by gem level (GrantedSkillSocketNumbers):")
  $sockets = Get-Content $socketsFile -Raw -Encoding UTF8 | ConvertFrom-Json
  $sockets | ForEach-Object {
    $summary.Add(("  level {0}: {1}" -f $_.Level, $_.Sockets))
  }
}
[System.IO.File]::WriteAllLines((Join-Path $work "summary.txt"), $summary, (New-Object System.Text.UTF8Encoding $false))

Write-Host ""
Write-Host "Done. Tables: $outDir" -ForegroundColor Green
Write-Host "Summary: $(Join-Path $work 'summary.txt')"
Write-Host "This is game data: keep it out of the repository. Send summary.txt to the planner session."
