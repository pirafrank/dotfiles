function gitignore {
    param(
        [Parameter(Mandatory, ValueFromRemainingArguments)]
        [string[]]$Templates
    )
    $query = $Templates -join ','
    Invoke-RestMethod -Uri "https://www.toptal.com/developers/gitignore/api/$query"
}
