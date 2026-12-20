function vi {
    $minimalVimrc = Join-Path $env:USERPROFILE 'dotfiles\vim\minimal.vimrc'
    vim -u $minimalVimrc @args
}
