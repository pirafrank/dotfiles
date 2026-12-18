<#
.SYNOPSIS
  Manages Windows-to-WSL2 port forwarding using netsh interface portproxy.

.DESCRIPTION
  Supports forwarding a port to the current WSL2 IPv4 address (fwd),
  listing existing portproxy rules (list), deleting all rules (delete),
  and displaying usage help (help / -Help). Prints help when run with no arguments.

.PARAMETER Action
  The action to perform: fwd, list, delete, or help (default).

.PARAMETER ListenPort
  The Windows port to listen on (1-65535) for 'fwd'. Prompted if omitted.

.PARAMETER ConnectPort
  The WSL2 target port (1-65535) for 'fwd'. Defaults to ListenPort.

.PARAMETER ListenAddress
  The Windows address to listen on for 'fwd'. Defaults to 0.0.0.0.

.PARAMETER Help
  Displays the help menu.
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param (
  [Parameter(Position = 0)]
  [ValidateSet("fwd", "list", "delete", "help")]
  [string]$Action = "help",

  [Parameter(Position = 1)]
  [ValidateRange(1, 65535)]
  [int]$ListenPort,

  [Parameter(Position = 2)]
  [ValidateRange(1, 65535)]
  [int]$ConnectPort,

  [string]$ListenAddress = "0.0.0.0",

  [Alias("h")]
  [switch]$Help
)

function Show-Help {
  $scriptName = Split-Path -Leaf $PSCommandPath
  Write-Host @"
Usage:
  .\$scriptName [action] [options]

Actions:
  fwd      Forward a Windows port to WSL2 (prompts for port if omitted; requires Administrator)
  list     List all active portproxy rules
  delete   Delete all portproxy rules (requires Administrator)
  help     Show this help menu (default if no arguments are passed)

Options (for 'fwd'):
  -ListenPort <1-65535>     Windows port to listen on (positional 2nd arg)
  -ConnectPort <1-65535>    WSL2 target port; defaults to ListenPort (positional 3rd arg)
  -ListenAddress <ip>       Windows listen address; defaults to 0.0.0.0
  -WhatIf                   Show what changes would be made without applying them
  -Help, -h                 Show this help menu

Examples:
  .\$scriptName
  .\$scriptName fwd
  .\$scriptName fwd 4001
  .\$scriptName fwd 4001 -WhatIf
  .\$scriptName fwd -ListenPort 8080 -ConnectPort 3000
  .\$scriptName list
  .\$scriptName delete -WhatIf
"@
}

function Assert-Admin {
  $isAdmin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator
  )
  if (-not $isAdmin) {
    Write-Error "This action requires Administrator privileges to modify netsh portproxy rules."
    exit 1
  }
}

if ($Help -or $Action -eq "help") {
  Show-Help
  exit 0
}

switch ($Action) {
  "list" {
    Write-Host "Current portproxy rules:" -ForegroundColor Cyan
    netsh interface portproxy show all
    exit $LASTEXITCODE
  }

  "delete" {
    if (-not $WhatIfPreference) {
      Assert-Admin
    }
    if ($PSCmdlet.ShouldProcess("all portproxy rules", "netsh interface portproxy reset")) {
      Write-Host "Deleting all portproxy rules..." -ForegroundColor Yellow
      netsh interface portproxy reset
      if ($LASTEXITCODE -ne 0) {
        Write-Error "netsh failed with exit code $LASTEXITCODE."
        exit $LASTEXITCODE
      }
      Write-Host "All portproxy rules deleted." -ForegroundColor Green
    }
    exit 0
  }

  "fwd" {
    if (-not $WhatIfPreference) {
      Assert-Admin
    }

    # Check existing portproxy rules
    Write-Host "Current portproxy rules:" -ForegroundColor Cyan
    netsh interface portproxy show all

    # Prompt for ListenPort if not provided
    if (-not $PSBoundParameters.ContainsKey("ListenPort")) {
      while ($true) {
        $inputPort = Read-Host "Enter port to forward to WSL (1-65535)"
        $parsedPort = 0
        if ([int]::TryParse($inputPort, [ref]$parsedPort) -and $parsedPort -ge 1 -and $parsedPort -le 65535) {
          $ListenPort = $parsedPort
          break
        }
        Write-Warning "Invalid port '$inputPort'. Please enter a number between 1 and 65535."
      }
    }

    if (-not $PSBoundParameters.ContainsKey("ConnectPort")) {
      $ConnectPort = $ListenPort
    }

    # Resolve WSL2 IPv4 address
    $wslOutput = wsl hostname -I 2>&1
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($wslOutput)) {
      Write-Error "Failed to get WSL IP address. Ensure WSL is installed and running."
      exit 1
    }

    $wslIp = ($wslOutput -join " ").Trim() -split "\s+" | Where-Object {
      $addr = $null
      [System.Net.IPAddress]::TryParse($_, [ref]$addr) -and
        $addr.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork
    } | Select-Object -First 1

    if (-not $wslIp) {
      Write-Error "Could not parse a valid IPv4 address from WSL output: '$wslOutput'"
      exit 1
    }

    if ($PSCmdlet.ShouldProcess("${ListenAddress}:${ListenPort} -> ${wslIp}:${ConnectPort}", "netsh interface portproxy set v4tov4")) {
      Write-Host "Forwarding ${ListenAddress}:${ListenPort} -> ${wslIp}:${ConnectPort}..." -ForegroundColor Cyan
      netsh interface portproxy set v4tov4 listenport=$ListenPort listenaddress=$ListenAddress connectport=$ConnectPort connectaddress=$wslIp
      if ($LASTEXITCODE -ne 0) {
        Write-Error "netsh failed with exit code $LASTEXITCODE."
        exit $LASTEXITCODE
      }

      Write-Host "Updated portproxy rules:" -ForegroundColor Green
      netsh interface portproxy show all
    }
  }
}
