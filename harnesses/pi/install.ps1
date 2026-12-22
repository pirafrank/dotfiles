#Requires -Version 7.0
[CmdletBinding()]
param(
  [switch]$Check,
  [switch]$Uninstall
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if ($Check -and $Uninstall) {
  throw 'Usage: install.ps1 [-Check | -Uninstall]'
}

$PiDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$HarnessDir = Split-Path -Parent $PiDir
$SkillsSrc = if ($env:SKILLS_SRC) { $env:SKILLS_SRC } else { Join-Path $HOME '.local/share/skills' }
$AgentDir = if ($env:PI_CODING_AGENT_DIR) { $env:PI_CODING_AGENT_DIR } else { Join-Path $HOME '.pi/agent' }
$Mode = if ($Check) { 'check' } else { 'sync' }

function Normalize-PathForCompare {
  param([Parameter(Mandatory)][string]$Path)
  try {
    return [System.IO.Path]::GetFullPath($Path).TrimEnd('\', '/').ToLowerInvariant()
  } catch {
    return $Path.TrimEnd('\', '/').ToLowerInvariant()
  }
}

function Get-LinkTargetPath {
  param([Parameter(Mandatory)][System.IO.FileSystemInfo]$Item)
  $target = $Item.LinkTarget
  if (-not $target) { return $null }
  if ([System.IO.Path]::IsPathRooted($target)) {
    return $target
  }
  $parent = Split-Path -Parent $Item.FullName
  return [System.IO.Path]::GetFullPath((Join-Path $parent $target))
}

function Test-IsOwnedTarget {
  param(
    [Parameter(Mandatory)][string]$Target,
    [Parameter(Mandatory)][string[]]$Roots
  )
  $normalizedTarget = Normalize-PathForCompare $Target
  foreach ($root in $Roots) {
    $normalizedRoot = Normalize-PathForCompare $root
    if ($normalizedTarget -eq $normalizedRoot -or $normalizedTarget.StartsWith("$normalizedRoot\")) {
      return $true
    }
  }
  return $false
}

function Set-OwnedLink {
  param(
    [Parameter(Mandatory)][string]$Source,
    [Parameter(Mandatory)][string]$Destination
  )
  $existing = Get-Item -LiteralPath $Destination -Force -ErrorAction SilentlyContinue
  if ($existing) {
    if ($existing.LinkType -ne 'SymbolicLink') {
      throw "Refusing to replace non-symlink: $Destination"
    }
    $currentTarget = Get-LinkTargetPath $existing
    if ($currentTarget -and (Normalize-PathForCompare $currentTarget) -eq (Normalize-PathForCompare $Source)) {
      return
    }
    Remove-Item -LiteralPath $Destination -Force
  }
  $parent = Split-Path -Parent $Destination
  if (-not (Test-Path -LiteralPath $parent)) {
    New-Item -ItemType Directory -Path $parent -Force | Out-Null
  }
  try {
    New-Item -ItemType SymbolicLink -Path $Destination -Target $Source -Force | Out-Null
  } catch {
    throw "Failed to create symlink '$Destination' -> '$Source'. Enable Windows Developer Mode or run PowerShell as Administrator. Details: $($_.Exception.Message)"
  }
}

function Remove-OwnedLink {
  param([Parameter(Mandatory)][string]$Destination)
  $item = Get-Item -LiteralPath $Destination -Force -ErrorAction SilentlyContinue
  if (-not $item -or $item.LinkType -ne 'SymbolicLink') { return }
  $target = Get-LinkTargetPath $item
  if ($target -and (Test-IsOwnedTarget -Target $target -Roots @($SkillsSrc, $HarnessDir))) {
    Remove-Item -LiteralPath $Destination -Force
  }
}

function Remove-OwnedChildLinks {
  param([Parameter(Mandatory)][string]$Root)
  if (-not (Test-Path -LiteralPath $Root)) { return }
  Get-ChildItem -LiteralPath $Root -Force -Recurse -Depth 2 |
    Where-Object { $_.LinkType -eq 'SymbolicLink' } |
    ForEach-Object { Remove-OwnedLink $_.FullName }
}

if ($Uninstall) {
  Remove-OwnedChildLinks (Join-Path $AgentDir 'skills')
  foreach ($resource in @('AGENTS.md', 'roles', 'agents', 'prompts', 'settings.json', 'harness.json', 'model-router.json', 'extensions')) {
    Remove-OwnedLink (Join-Path $AgentDir $resource)
  }
  Write-Host 'Pi harness links uninstalled.'
  exit 0
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw 'node is required'
}

if ($Mode -eq 'sync') {
  if (-not (Test-Path -LiteralPath $SkillsSrc -PathType Container)) {
    throw "Skills source is missing: $SkillsSrc`nMaybe you want to git clone https://github.com/pirafrank/skills.git and symlink ~/.local/share/skills to it"
  }
  if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw 'npm is required'
  }
  if (-not (Get-Command pi -ErrorAction SilentlyContinue)) {
    throw 'Pi CLI is required'
  }
}

$syncScript = @'
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const [directory, mode] = process.argv.slice(-2);
const { validatePackages } = await import(pathToFileURL(join(directory, "lib", "packages.mjs")).href);
const lock = JSON.parse(readFileSync(join(directory, "packages.lock.json"), "utf8"));
const settings = JSON.parse(readFileSync(join(directory, "settings.json"), "utf8"));
const packages = validatePackages(lock, settings);
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 19)) {
  throw new Error("Pi requires Node >=22.19.0");
}

const useShell = process.platform === "win32";

if (mode === "sync") {
  const packageJson = readFileSync(join(directory, "package.json"));
  const lockfile = readFileSync(join(directory, "package-lock.json"));
  const lockHash = createHash("sha256").update(packageJson).update("\0").update(lockfile).digest("hex");
  const modulesDirectory = join(directory, "node_modules");
  const marker = join(modulesDirectory, ".pi-package-lock-hash");
  let installedHash;
  try { installedHash = readFileSync(marker, "utf8").trim(); } catch {}
  let installedTreeMatches = false;
  try {
    const expected = JSON.parse(lockfile.toString("utf8")).packages;
    const installed = JSON.parse(readFileSync(join(modulesDirectory, ".package-lock.json"), "utf8")).packages;
    const optionalNames = new Set();
    for (const entry of Object.values(expected)) {
      for (const name of Object.keys(entry.optionalDependencies ?? {})) optionalNames.add(name);
    }
    const packageName = (p) => p.slice(p.lastIndexOf("node_modules/") + 13);
    const platformMatches = (entry) => {
      for (const [field, value] of [["os", process.platform], ["cpu", process.arch]]) {
        const restrictions = entry[field];
        if (!Array.isArray(restrictions)) continue;
        if (restrictions.some((item) => item === `!${value}`)) return false;
        if (restrictions.some((item) => !item.startsWith("!")) && !restrictions.includes(value)) return false;
      }
      return true;
    };
    installedTreeMatches = true;
    for (const [p, entry] of Object.entries(installed)) {
      if (!p) continue;
      const locked = expected[p];
      if (!locked || locked.version !== entry.version) { installedTreeMatches = false; break; }
      if (!entry.link) {
        const manifest = JSON.parse(readFileSync(join(modulesDirectory, p, "package.json"), "utf8"));
        if (manifest.version !== locked.version) { installedTreeMatches = false; break; }
      }
    }
    if (installedTreeMatches) {
      for (const [p, entry] of Object.entries(expected)) {
        if (!p || !platformMatches(entry) || installed[p]) continue;
        if (!optionalNames.has(packageName(p))) { installedTreeMatches = false; break; }
      }
    }
  } catch {
    installedTreeMatches = false;
  }
  if (installedHash !== lockHash || !installedTreeMatches) {
    const result = spawnSync("npm", ["--prefix", directory, "ci"], { stdio: "inherit", shell: useShell });
    if (result.status !== 0) process.exit(result.status ?? 1);
    mkdirSync(modulesDirectory, { recursive: true });
    writeFileSync(marker, `${lockHash}\n`);
  }
}

const agentDirectory = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
for (const spec of packages) {
  if (mode === "check") { console.log(`approved package: ${spec}`); continue; }
  const match = /^npm:(.+)@([^@]+)$/.exec(spec);
  const manifestPath = join(agentDirectory, "npm", "node_modules", match[1], "package.json");
  let installedVersion;
  try { installedVersion = JSON.parse(readFileSync(manifestPath, "utf8")).version; } catch {}
  if (installedVersion === match[2]) continue;
  const result = spawnSync("pi", ["install", spec], { stdio: "inherit", shell: useShell });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
console.log(lock.packages.length === 0 ? "No third-party Pi packages are approved." : "Pi package parity complete.");
'@

function Invoke-NodeModuleScript {
  param(
    [Parameter(Mandatory)][string]$Script,
    [string[]]$Arguments = @()
  )
  $tempFile = Join-Path ([System.IO.Path]::GetTempPath()) "pi-install-$([guid]::NewGuid().ToString('N')).mjs"
  try {
    [System.IO.File]::WriteAllText($tempFile, $Script, [System.Text.UTF8Encoding]::new($false))
    & node $tempFile @Arguments
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  } finally {
    Remove-Item -LiteralPath $tempFile -Force -ErrorAction SilentlyContinue
  }
}

if ($Mode -eq 'check') {
  Invoke-NodeModuleScript -Script $syncScript -Arguments @($PiDir, 'check')
  exit 0
}

# Validate packages and Node version before creating links.
$validateScript = @'
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const directory = process.argv.at(-1);
const { validatePackages } = await import(pathToFileURL(join(directory, "lib", "packages.mjs")).href);
const lock = JSON.parse(readFileSync(join(directory, "packages.lock.json"), "utf8"));
const settings = JSON.parse(readFileSync(join(directory, "settings.json"), "utf8"));
validatePackages(lock, settings);
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 19)) {
  throw new Error("Pi requires Node >=22.19.0");
}
'@

Invoke-NodeModuleScript -Script $validateScript -Arguments @($PiDir)

$skillsDest = Join-Path $AgentDir 'skills'
New-Item -ItemType Directory -Path $skillsDest -Force | Out-Null

$skillsChildrenDir = Join-Path $SkillsSrc 'skills'
if (Test-Path -LiteralPath $skillsChildrenDir -PathType Container) {
  Get-ChildItem -LiteralPath $skillsChildrenDir -Directory | ForEach-Object {
    Set-OwnedLink -Source $_.FullName -Destination (Join-Path $skillsDest $_.Name)
  }
}

$agentsMdSrc = Join-Path $SkillsSrc 'AGENTS.md'
if (Test-Path -LiteralPath $agentsMdSrc) {
  Set-OwnedLink -Source $agentsMdSrc -Destination (Join-Path $AgentDir 'AGENTS.md')
}

Set-OwnedLink -Source (Join-Path $SkillsSrc 'roles') -Destination (Join-Path $AgentDir 'agents')
Set-OwnedLink -Source (Join-Path $SkillsSrc 'prompts') -Destination (Join-Path $AgentDir 'prompts')

$settingsDest = Join-Path $AgentDir 'settings.json'
$existingSettings = Get-Item -LiteralPath $settingsDest -Force -ErrorAction SilentlyContinue
if ($existingSettings -and $existingSettings.LinkType -ne 'SymbolicLink') {
  $backupDate = Get-Date -Format 'yyyyMMdd'
  $settingsBackup = "$settingsDest.bkp_$backupDate"
  if (Test-Path -LiteralPath $settingsBackup) {
    throw "Refusing to replace existing settings backup: $settingsBackup"
  }
  Move-Item -LiteralPath $settingsDest -Destination $settingsBackup
  Write-Host "Existing Pi settings backed up to: $settingsBackup"
}

Set-OwnedLink -Source (Join-Path $PiDir 'settings.json') -Destination $settingsDest
Set-OwnedLink -Source (Join-Path $PiDir 'harness.json') -Destination (Join-Path $AgentDir 'harness.json')
Set-OwnedLink -Source (Join-Path $PiDir 'model-router.json') -Destination (Join-Path $AgentDir 'model-router.json')
Set-OwnedLink -Source (Join-Path $PiDir 'extensions') -Destination (Join-Path $AgentDir 'extensions')

Invoke-NodeModuleScript -Script $syncScript -Arguments @($PiDir, 'sync')
