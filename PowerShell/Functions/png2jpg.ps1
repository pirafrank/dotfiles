function png2jpg {
    param(
        [Parameter(Mandatory, ValueFromRemainingArguments)]
        [string[]]$Files
    )

    if (-not (Get-Command magick -ErrorAction SilentlyContinue)) {
        Write-Error 'ImageMagick is not installed. Please install it to use this command.'
        return
    }

    foreach ($f in $Files) {
        if (-not (Test-Path -LiteralPath $f -PathType Leaf)) {
            Write-Error "png2jpg: file does not exist: $f"
            return
        }
        $out = [IO.Path]::ChangeExtension($f, '.jpg')
        magick $f -resize '1200x>' -quality 90 $out
    }
}
