function ghlr {
    $runId = gh run list --limit 1 --json databaseId -q '.[0].databaseId'
    if (-not $runId) {
        Write-Error 'No workflow runs found.'
        return
    }
    $watchOut = gh run watch $runId 2>&1 | Out-String
    if ($watchOut -match 'already') {
        Write-Host "Run $runId has completed."
        gh run view $runId
    } else {
        $watchOut
    }
}
