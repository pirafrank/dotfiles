function cs {
    param([Parameter(Position = 0)][string]$Topic)
    $url = if ($Topic) { "https://cheat.sh/$Topic" } else { 'https://cheat.sh/' }
    curl.exe -sSL $url | Out-Host -Paging
}
