function rates {
    param([Parameter(Position = 0)][string]$Query)
    $url = if ($Query) { "https://rate.sx/$Query" } else { 'https://rate.sx/' }
    curl.exe -sSL $url
}
