# Git worktree helpers (shared lazy-loaded file for gwa, gwb, gwj, gwr, gwp, gwre).
# Remove sibling lazy stubs on first load to match the java.ps1 convention.
foreach ($fn in 'gwa', 'gwb', 'gwj', 'gwr', 'gwp', 'gwre') {
    Remove-Item "function:global:$fn" -Force -ErrorAction SilentlyContinue
}

function gwa {
    param(
        [Parameter(Mandatory, Position = 0)]
        [string]$BranchName
    )
    $append = $BranchName -replace '/', '_'
    $repoRoot = git rev-parse --show-toplevel
    if ($LASTEXITCODE -ne 0 -or -not $repoRoot) { return }
    $repoName = Split-Path -Leaf $repoRoot
    git worktree add (Join-Path '..' "$repoName-$append") $BranchName
}

function gwj {
    $selection = git worktree list | fzf
    if (-not $selection) { return }
    $target = ($selection -split '\s+')[0]
    if ($target) { Set-Location $target }
}

function gwb  { git worktree add -b @args }
function gwr  { git worktree remove @args }
function gwp  { git worktree prune @args }
function gwre { git worktree repair @args }
