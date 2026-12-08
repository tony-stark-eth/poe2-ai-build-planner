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

  Windows PowerShell 5.1 or PowerShell 7. Needs Node.js 22 or newer (winget install OpenJS.NodeJS.LTS).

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
  # Tables and columns to export (JSON). Defaults to tables.json next to this script.
  [string]$TablesFile = (Join-Path $PSScriptRoot "tables.json")
)

Set-StrictMode -Version 3
$ErrorActionPreference = "Stop"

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

# 1. Node.js
$node = Get-Command node -ErrorAction SilentlyContinue
if ($null -eq $node) { Stop-With "Node.js is missing. Install it with: winget install OpenJS.NodeJS.LTS (then open a new window)." }
$nodeVersion = (& node --version).Trim()
if ([int]($nodeVersion.TrimStart("v").Split(".")[0]) -lt 22) { Stop-With "Node.js $nodeVersion is too old; pathofexile-dat needs 22 or newer." }
$npx = Get-Command npx.cmd -ErrorAction SilentlyContinue
$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if ($null -eq $npx -or $null -eq $npm) { Stop-With "npx.cmd or npm.cmd was not found next to Node.js." }
# The exact version is resolved once and named in the manifest, so a result can be made again.
$toolExact = (& $npm.Source view "pathofexile-dat@$ToolVersion" version 2>$null | Select-Object -Last 1)
if (-not $toolExact) { Stop-With "npm could not find pathofexile-dat@$ToolVersion (no network?)." }
$toolExact = "$toolExact".Trim().Trim("'")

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

# 3. Tables
if (-not (Test-Path $TablesFile)) { Stop-With "Tables file not found: $TablesFile" }
$tables = Get-Content $TablesFile -Raw | ConvertFrom-Json

# 4. Working folder
$stamp = Get-Date -Format "yyyy-MM-dd_HHmm"
$work = Join-Path $OutRoot $stamp
New-Item -ItemType Directory -Force -Path $work | Out-Null

# pathofexile-dat takes the PoE2 schema only when the path contains "Path of Exile 2" (an Epic folder does not),
# so it reads the game through a junction of that name. The junction is removed afterwards, never its target.
$junction = $null
$config = [ordered]@{ translations = @("English"); tables = $tables }
if ($Patch) {
  $config.Insert(0, "patch", $Patch)
} else {
  $junction = Join-Path $work "Path of Exile 2"
  New-Item -ItemType Junction -Path $junction -Target $GameDir | Out-Null
  $config.Insert(0, "steam", $junction)
}
$configJson = $config | ConvertTo-Json -Depth 6
[System.IO.File]::WriteAllText((Join-Path $work "config.json"), $configJson, (New-Object System.Text.UTF8Encoding $false))

# 5. Export
Write-Host "Exporting to $work ..."
Push-Location $work
try {
  & $npx.Source --yes "pathofexile-dat@$toolExact"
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
$files = @(Get-ChildItem -Path $outDir -Filter *.json)
$manifest = [ordered]@{
  made = (Get-Date).ToString("s")
  source = $(if ($Patch) { "patch $Patch (patch-poe2.poecdn.com)" } else { "install" })
  tool = "pathofexile-dat@$toolExact"
  node = $nodeVersion
  files = @($files | ForEach-Object { [ordered]@{ name = $_.Name; sha256 = (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower() } })
}
[System.IO.File]::WriteAllText((Join-Path $work "manifest.json"), ($manifest | ConvertTo-Json -Depth 5), (New-Object System.Text.UTF8Encoding $false))

$summary = New-Object System.Collections.Generic.List[string]
$summary.Add("Path of Exile 2 data export, $($manifest.made), $($manifest.source)")
$areasFile = Join-Path $outDir "WorldAreas.json"
if (Test-Path $areasFile) {
  $areas = Get-Content $areasFile -Raw -Encoding UTF8 | ConvertFrom-Json
  $summary.Add("")
  $summary.Add("Area levels per act (towns, hideouts and map areas left out):")
  $areas | Where-Object { -not $_.IsTown -and -not $_.IsHideout -and -not $_.IsMapArea -and $_.AreaLevel -gt 0 } |
    Group-Object Act | Sort-Object { [int]$_.Name } | ForEach-Object {
      $levels = $_.Group | Measure-Object AreaLevel -Minimum -Maximum
      $summary.Add(("  act {0}: levels {1} to {2}, {3} areas" -f $_.Name, $levels.Minimum, $levels.Maximum, $levels.Count))
    }
  $summary.Add("")
  $summary.Add("Areas whose id or name speaks of a trial or an ascendancy:")
  $areas | Where-Object { "$($_.Id) $($_.Name)" -match 'Trial|Sekhema|Chaos|Ascend|Labyrinth' } | ForEach-Object {
    $summary.Add(("  {0} | {1} | act {2} | level {3}" -f $_.Id, $_.Name, $_.Act, $_.AreaLevel))
  }
}
$socketsFile = Join-Path $outDir "GrantedSkillSocketNumbers.json"
if (Test-Path $socketsFile) {
  $summary.Add("")
  $summary.Add("Support sockets by gem level (GrantedSkillSocketNumbers):")
  Get-Content $socketsFile -Raw -Encoding UTF8 | ConvertFrom-Json | ForEach-Object {
    $summary.Add(("  level {0}: {1}" -f $_.Level, $_.Sockets))
  }
}
[System.IO.File]::WriteAllLines((Join-Path $work "summary.txt"), $summary, (New-Object System.Text.UTF8Encoding $false))

Write-Host ""
Write-Host "Done. Tables: $outDir" -ForegroundColor Green
Write-Host "Summary: $(Join-Path $work 'summary.txt')"
Write-Host "This is game data: keep it out of the repository. Send summary.txt to the planner session."
