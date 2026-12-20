function wth {
    param([Parameter(Position = 0)][string]$Location)
    $url = if ($Location) { "https://wttr.in/$Location" } else { 'https://wttr.in/' }
    curl.exe -sSL $url
}
