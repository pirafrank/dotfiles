function Get-TailscalePrimary {
    param(
        [string]$Expected = 'dimora-gi'
    )

    if (-not (Get-Command tailscale -ErrorAction SilentlyContinue)) {
        Write-Warning "tailscale CLI not found."
        return
    }

    $status = tailscale status --json 2>$null | ConvertFrom-Json
    if (-not $status -or $status.BackendState -ne 'Running') {
        Write-Warning "Tailscale is not running (state: $($status.BackendState)). Start Tailscale to check primary routes."
        return
    }

    $nodes = @($status.Self)
    if ($status.Peer) {
        $nodes += $status.Peer.PSObject.Properties.Value
    }
    $primaries = $nodes | Where-Object { $_ -and $_.PrimaryRoutes }

    if (-not $primaries) {
        Write-Warning "No active primary Tailscale subnet router found."
        return
    }

    foreach ($node in $primaries) {
        $routes = $node.PrimaryRoutes -join ', '
        if ($node.HostName -eq $Expected) {
            Write-Host "OK: $($node.HostName) is primary ($routes)" -ForegroundColor Green
        }
        else {
            Write-Warning "$($node.HostName) is primary instead of $Expected ($routes)"
        }
    }
}
