function termcolors {
    $esc = [char]27
    for ($i = 0; $i -le 255; $i++) {
        $label = 'color{0,-5}' -f $i
        Write-Host -NoNewline "$esc[38;5;${i}m$label$esc[0m"
        if ((($i + 1) % 8) -eq 0) {
            Write-Host ''
        }
    }
}
