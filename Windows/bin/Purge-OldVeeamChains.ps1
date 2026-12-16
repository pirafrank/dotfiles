<#
.SYNOPSIS
    Finds and optionally quarantines or deletes obsolete Veeam backup chains.

.DESCRIPTION
    Reads Veeam's VBM metadata file for the configured repository, resolves each
    storage entry to its root VBK chain, and identifies complete older chains
    while preserving the newest VBK chain.

    Running this script with no parameters, -Help, -h, --help, or -Action Help
    displays this help message without modifying any files.

.PARAMETER Action
    The operation to perform:
      Help        Show this help message (default when no parameters are passed).
      Preview     List old-chain files that would be selected, without modifying anything.
      Quarantine  Move old-chain files into a timestamped _old_veeam_chains_* folder.
      Delete      Permanently delete old-chain files after interactive confirmation.

.PARAMETER Help
    Displays this help message. Alias: -h.

.EXAMPLE
    .\Purge-OldVeeamChains.ps1
    Displays this help message.

.EXAMPLE
    .\Purge-OldVeeamChains.ps1 -Action Preview
    Safely previews which old-chain .vbk and .vib files would be targeted.

.EXAMPLE
    .\Purge-OldVeeamChains.ps1 -Action Quarantine
    Moves old-chain files into a timestamped quarantine directory in the backup share.

.EXAMPLE
    .\Purge-OldVeeamChains.ps1 -Action Delete -WhatIf
    Simulates permanent deletion using PowerShell's -WhatIf support.
#>
[CmdletBinding(SupportsShouldProcess, DefaultParameterSetName = 'Run')]
param(
    [Parameter(Position = 0, ParameterSetName = 'Run')]
    [ArgumentCompleter({
        param($commandName, $parameterName, $wordToComplete, $commandAst, $fakeBoundParameters)
        'Help', 'Preview', 'Quarantine', 'Delete' | Where-Object { $_ -like "$wordToComplete*" }
    })]
    [string]$Action = 'Help',

    [Parameter(ParameterSetName = 'Help')]
    [Alias('h')]
    [switch]$Help
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if ($Help -or $Action -in 'Help', '--help', '-h') {
    Get-Help -Full $PSCommandPath
    return
}

if ($Action -notin 'Preview', 'Quarantine', 'Delete') {
    throw "Invalid Action '$Action'. Valid actions are: Help, Preview, Quarantine, Delete."
}

# Fixed repository for this PC and Veeam job.
$BackupPath = '\\10.21.0.42\devices_dell3561\dell3561_veeam_backups\Job CSLCTAPWNB034'
$VbmPath = Join-Path $BackupPath 'Job CSLCTAPWNB034.vbm'

function Get-OptionalXmlValue {
    param(
        [Parameter(Mandatory)]
        [System.Xml.XmlElement]$Element,

        [Parameter(Mandatory)]
        [string]$Name
    )

    if ($Element.HasAttribute($Name)) {
        return $Element.GetAttribute($Name)
    }

    $child = $Element.SelectSingleNode($Name)
    if ($null -ne $child) {
        return $child.InnerText
    }

    return ''
}

function Convert-VeeamUtcTime {
    param(
        [Parameter(Mandatory)]
        [string]$Value
    )

    $culture = [System.Globalization.CultureInfo]::GetCultureInfo('en-US')
    $styles = [System.Globalization.DateTimeStyles]::AssumeUniversal -bor
              [System.Globalization.DateTimeStyles]::AdjustToUniversal

    return [datetime]::Parse($Value, $culture, $styles)
}

function Get-RootStorageId {
    param(
        [Parameter(Mandatory)]
        [string]$StorageId,

        [Parameter(Mandatory)]
        [hashtable]$StorageById,

        [Parameter(Mandatory)]
        [hashtable]$RootCache
    )

    if ($RootCache.ContainsKey($StorageId)) {
        return $RootCache[$StorageId]
    }

    $visited = [System.Collections.Generic.HashSet[string]]::new()
    $currentId = $StorageId

    while ($true) {
        if (-not $visited.Add($currentId)) {
            throw "A circular LinkId relationship was detected at storage ID $currentId."
        }

        if (-not $StorageById.ContainsKey($currentId)) {
            throw "Storage ID $currentId is referenced but not present in the VBM metadata."
        }

        $storage = $StorageById[$currentId]
        $linkId = Get-OptionalXmlValue -Element $storage -Name 'LinkId'

        if ([string]::IsNullOrWhiteSpace($linkId)) {
            $rootId = $currentId
            break
        }

        $currentId = $linkId
    }

    foreach ($id in $visited) {
        $RootCache[$id] = $rootId
    }

    return $rootId
}

if (-not (Test-Path -LiteralPath $BackupPath -PathType Container)) {
    throw "The backup directory is not accessible: $BackupPath"
}

if (-not (Test-Path -LiteralPath $VbmPath -PathType Leaf)) {
    throw "The VBM metadata file was not found: $VbmPath"
}

# Load Veeam's XML metadata without modifying it.
[xml]$Vbm = Get-Content -LiteralPath $VbmPath -Raw

$StorageNodes = @($Vbm.SelectNodes('//Storage'))

if ($StorageNodes.Count -eq 0) {
    throw 'No Storage entries were found in the VBM metadata.'
}

$StorageById = @{}

foreach ($storage in $StorageNodes) {
    $id = Get-OptionalXmlValue -Element $storage -Name 'Id'

    if ([string]::IsNullOrWhiteSpace($id)) {
        throw 'A Storage entry without an Id was found in the VBM metadata.'
    }

    if ($StorageById.ContainsKey($id)) {
        throw "Duplicate Storage ID found in the VBM metadata: $id"
    }

    $StorageById[$id] = $storage
}

$RootCache = @{}
$StorageRecords = foreach ($storage in $StorageNodes) {
    $storageId = Get-OptionalXmlValue -Element $storage -Name 'Id'
    $rootId = Get-RootStorageId `
        -StorageId $storageId `
        -StorageById $StorageById `
        -RootCache $RootCache

    $filePath = [string]$storage.FilePath
    $creationTimeUtc = Convert-VeeamUtcTime -Value ([string]$storage.CreationTimeUtc)

    [pscustomobject]@{
        StorageId       = $storageId
        RootId          = $rootId
        LinkId          = Get-OptionalXmlValue -Element $storage -Name 'LinkId'
        FilePath        = $filePath
        Extension       = [System.IO.Path]::GetExtension($filePath).ToLowerInvariant()
        CreationTimeUtc = $creationTimeUtc
    }
}

# Chain roots are Storage entries with no LinkId. A valid root should be a VBK.
$ChainRoots = @(
    $StorageRecords |
        Where-Object {
            [string]::IsNullOrWhiteSpace($_.LinkId) -and
            $_.Extension -eq '.vbk'
        } |
        Sort-Object CreationTimeUtc
)

if ($ChainRoots.Count -lt 2) {
    Write-Host 'Fewer than two independent VBK chain roots were found.' -ForegroundColor Yellow
    Write-Host 'There is no complete older chain that this script can safely remove.' -ForegroundColor Yellow
    return
}

# Preserve the chain whose root VBK has the newest creation time.
$CurrentRoot = $ChainRoots | Select-Object -Last 1
$OldRootIds = @(
    $ChainRoots |
        Where-Object RootId -ne $CurrentRoot.RootId |
        Select-Object -ExpandProperty RootId
)

$OldChainRecords = @(
    $StorageRecords |
        Where-Object {
            $_.RootId -in $OldRootIds -and
            $_.Extension -in '.vbk', '.vib'
        } |
        Sort-Object CreationTimeUtc
)

if ($OldChainRecords.Count -eq 0) {
    Write-Host 'No files belonging to older chains were found.' -ForegroundColor Green
    return
}

# Resolve metadata paths to real files and reject paths outside this repository.
$BackupPathFull = [System.IO.Path]::GetFullPath($BackupPath).TrimEnd('\')
$FilesToProcess = @(foreach ($record in $OldChainRecords) {
    $filePathFull = [System.IO.Path]::GetFullPath($record.FilePath)

    if (-not $filePathFull.StartsWith($BackupPathFull + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "The VBM references a file outside the configured repository: $filePathFull"
    }

    if (-not (Test-Path -LiteralPath $filePathFull -PathType Leaf)) {
        Write-Warning "Referenced old-chain file is already missing: $filePathFull"
        continue
    }

    $file = Get-Item -LiteralPath $filePathFull

    [pscustomobject]@{
        RootId          = $record.RootId
        Name            = $file.Name
        FullName        = $file.FullName
        SizeGB          = [math]::Round($file.Length / 1GB, 2)
        Length          = $file.Length
        CreationTimeUtc = $record.CreationTimeUtc
        LastWriteTime   = $file.LastWriteTime
    }
})

if ($FilesToProcess.Count -eq 0) {
    Write-Host 'No existing old-chain files remain to process.' -ForegroundColor Green
    return
}

$TotalBytes = ($FilesToProcess | Measure-Object Length -Sum).Sum
$TotalGB = [math]::Round($TotalBytes / 1GB, 2)

Write-Host ''
Write-Host 'Newest chain that will be preserved:' -ForegroundColor Green
Write-Host "  Root VBK: $($CurrentRoot.FilePath)"
Write-Host "  Created:  $($CurrentRoot.CreationTimeUtc.ToLocalTime())"

Write-Host ''
Write-Host 'Complete older-chain files selected:' -ForegroundColor Yellow

$FilesToProcess |
    Select-Object RootId, Name, SizeGB, LastWriteTime |
    Format-Table -AutoSize

Write-Host "Files selected: $($FilesToProcess.Count)"
Write-Host "Total selected: $TotalGB GB"
Write-Host "Action: $Action"
Write-Host ''

switch ($Action) {
    'Preview' {
        Write-Host 'Preview complete. No files were moved or deleted.' -ForegroundColor Cyan
        Write-Host "To quarantine these files, run: .\Purge-OldVeeamChains.ps1 -Action Quarantine"
        Write-Host "To delete them directly, run: .\Purge-OldVeeamChains.ps1 -Action Delete"
    }

    'Quarantine' {
        $timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
        $QuarantinePath = Join-Path $BackupPath "_old_veeam_chains_$timestamp"

        if ($PSCmdlet.ShouldProcess($QuarantinePath, "Create quarantine directory and move $($FilesToProcess.Count) files")) {
            New-Item -ItemType Directory -Path $QuarantinePath -Force | Out-Null

            foreach ($file in $FilesToProcess) {
                Move-Item `
                    -LiteralPath $file.FullName `
                    -Destination $QuarantinePath `
                    -ErrorAction Stop `
                    -Verbose
            }

            Write-Host ''
            Write-Host "Old chains moved to: $QuarantinePath" -ForegroundColor Green
            Write-Host 'No disk space is reclaimed until this quarantine directory is deleted.' -ForegroundColor Yellow
            Write-Host 'Verify the newest restore points and perform a test restore before removing it.' -ForegroundColor Yellow
        }
    }

    'Delete' {
        $confirmation = Read-Host "Type DELETE $($FilesToProcess.Count) FILES to permanently remove $TotalGB GB"
        $expected = "DELETE $($FilesToProcess.Count) FILES"

        if ($confirmation -cne $expected) {
            Write-Host 'Confirmation did not match. Nothing was deleted.' -ForegroundColor Yellow
            return
        }

        foreach ($file in $FilesToProcess) {
            if ($PSCmdlet.ShouldProcess($file.FullName, 'Permanently delete old Veeam chain file')) {
                Remove-Item `
                    -LiteralPath $file.FullName `
                    -Force `
                    -ErrorAction Stop `
                    -Verbose
            }
        }

        Write-Host ''
        Write-Host "Deletion complete. Approximately $TotalGB GB was selected for removal." -ForegroundColor Green
        Write-Host 'The VBM metadata file was left untouched.' -ForegroundColor Green
    }
}
