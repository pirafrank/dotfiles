function dotup {
    $dotfiles = Join-Path $env:USERPROFILE 'dotfiles'
    Push-Location $dotfiles
    try {
        $branch = git rev-parse --abbrev-ref HEAD
        if ($branch -eq 'main') {
            git pull --rebase --autostash origin main
        } else {
            Write-Warning "Error: can't update dotfiles repo, not on 'main' branch."
        }
    } finally {
        Pop-Location
    }
}
