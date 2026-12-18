# Create a directory and cd into it, or fix the last cd if it failed because the directory didn't exist.
function mkcd {
    param(
        [Parameter(Position = 0)]
        [string]$Path
    )

    if (-not $Path) {
        $lastCmd = (Get-History -Count 1 -ErrorAction SilentlyContinue).CommandLine
        if ($lastCmd -match '^\s*(?:cd|Set-Location|sl)\s+(.+)$') {
            $Path = $Matches[1].Trim()
            if ($Path -match '^([''"])(.*)\1$') {
                $Path = $Matches[2]
            }
        } else {
            Write-Output "Exactly one argument expected, or run after a 'cd some_dir' that exited on error for some_dir non existing."
            return
        }
    }

    New-Item -ItemType Directory -Path $Path -Force -ErrorAction Stop | Out-Null
    Set-Location -Path $Path
}
