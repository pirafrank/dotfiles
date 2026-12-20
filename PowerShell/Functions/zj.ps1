function zj {
    $localLayout = '.zellij_layout.kdl'
    if ($args.Count -eq 0) {
        if (Test-Path -LiteralPath $localLayout -PathType Leaf) {
            zellij --layout $localLayout
        } else {
            zellij --layout some-tabs
        }
    } else {
        zellij @args
    }
}
