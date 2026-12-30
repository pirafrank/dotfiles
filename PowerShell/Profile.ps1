# this is a comment, in case you forget how to make one!

$script:DotfilesRoot  = Join-Path $env:USERPROFILE 'dotfiles'
$script:FunctionsRoot = Join-Path $script:DotfilesRoot 'PowerShell\Functions'
$script:ModulesRoot   = Join-Path $script:DotfilesRoot 'PowerShell\Modules'

function Register-LazyCommand {
    param(
        [Parameter(Mandatory)][string]$Name,
        [Parameter(Mandatory)][string]$SourceFile
    )
    $path = (Join-Path $script:FunctionsRoot $SourceFile) -replace "'", "''"
    $sb = [scriptblock]::Create(@"
param([Parameter(ValueFromRemainingArguments=`$true)][object[]]`$args)
. '$path'
Remove-Item 'function:global:$Name' -Force -ErrorAction SilentlyContinue
& '$Name' @args
"@)
    Set-Item "function:global:$Name" -Value $sb
}

function Register-LazyFnmCommand {
    param([Parameter(Mandatory)][string]$Name)
    $path = (Join-Path $script:FunctionsRoot 'fnm.ps1') -replace "'", "''"
    $sb = [scriptblock]::Create(@"
. '$path'
Initialize-Fnm
`$command = Get-Command '$Name' -CommandType Application -ErrorAction Stop | Select-Object -First 1
if (`$MyInvocation.ExpectingInput) {
    `$input | & `$command.Source @args
} else {
    & `$command.Source @args
}
"@)
    Set-Item "function:global:$Name" -Value $sb
}

Set-Alias -Name man -Value Get-Help -Option AllScope
Set-Alias -Name dir -Value Get-ChildItem -Option AllScope
Set-Alias -Name l -Value ls -Option AllScope
Set-Alias -Name which -Value get-command -Option AllScope
Set-Alias lg lazygit
Set-Alias ldk lazydocker
Set-Alias -Name open -Value Invoke-Item -Option AllScope
Set-Alias -Name touch -Value New-Item -Option AllScope

Set-Alias k kubectl
Set-Alias dk docker

# override 'cat' alias to use 'bat' instead.
# removal is necessary because 'cat' is a built-in alias for Get-Content in pwsh
Remove-Item alias:cat -Force
Set-Alias -Name cat -Value bat -Option AllScope -Force

Set-Alias ll ls
Set-Alias g git
Set-Alias j just

# NOTE: do not set 'nv' as an alias for nvim,
#       because it conflicts with pwsh nv -> New-Variable built-in alias.

# additional aliases from zsh config
Set-Alias gitc git-crypt
Set-Alias ydl youtube-dl
Set-Alias py python
Set-Alias py3 python3
Set-Alias terra terraform

# git worktree helpers (shared lazy-loaded file; replaces invalid Set-Alias entries)
Register-LazyCommand -Name gwa  -SourceFile 'git-worktree.ps1'
Register-LazyCommand -Name gwb  -SourceFile 'git-worktree.ps1'
Register-LazyCommand -Name gwj  -SourceFile 'git-worktree.ps1'
Register-LazyCommand -Name gwr  -SourceFile 'git-worktree.ps1'
Register-LazyCommand -Name gwp  -SourceFile 'git-worktree.ps1'
Register-LazyCommand -Name gwre -SourceFile 'git-worktree.ps1'

Register-LazyCommand -Name gg                -SourceFile 'gg.ps1'
Register-LazyCommand -Name gwl               -SourceFile 'gwl.ps1'
Register-LazyCommand -Name epoch             -SourceFile 'epoch.ps1'
Register-LazyCommand -Name today             -SourceFile 'today.ps1'
Register-LazyCommand -Name now               -SourceFile 'now.ps1'
Register-LazyCommand -Name myip              -SourceFile 'myip.ps1'
Register-LazyCommand -Name serve             -SourceFile 'serve.ps1'
Register-LazyCommand -Name npmlist           -SourceFile 'npmlist.ps1'
Register-LazyCommand -Name npmlistg          -SourceFile 'npmlistg.ps1'
Register-LazyCommand -Name Invoke-Symlink    -SourceFile 'Invoke-Symlink.ps1'
Register-LazyCommand -Name uptime            -SourceFile 'uptime.ps1'
Register-LazyCommand -Name cd2               -SourceFile 'cd2.ps1'
Register-LazyCommand -Name mkcd              -SourceFile 'mkcd.ps1'
Register-LazyCommand -Name Get-Detailed-List -SourceFile 'Get-Detailed-List.ps1'
Register-LazyCommand -Name reload            -SourceFile 'reload.ps1'
Register-LazyCommand -Name yy                -SourceFile 'yy.ps1'
Register-LazyCommand -Name codex-enterprise  -SourceFile 'codex-enterprise.ps1'
Register-LazyCommand -Name dotup             -SourceFile 'dotup.ps1'
Register-LazyCommand -Name ghlr              -SourceFile 'ghlr.ps1'
Register-LazyCommand -Name gitignore         -SourceFile 'gitignore.ps1'
Register-LazyCommand -Name fp                -SourceFile 'fp.ps1'
Register-LazyCommand -Name cs                -SourceFile 'cs.ps1'
Register-LazyCommand -Name wth               -SourceFile 'wth.ps1'
Register-LazyCommand -Name rates             -SourceFile 'rates.ps1'
Register-LazyCommand -Name aws_tokens_clean  -SourceFile 'aws_tokens_clean.ps1'
Register-LazyCommand -Name rat               -SourceFile 'rat.ps1'
Register-LazyCommand -Name vi                -SourceFile 'vi.ps1'
Register-LazyCommand -Name png2jpg           -SourceFile 'png2jpg.ps1'
Register-LazyCommand -Name termcolors        -SourceFile 'termcolors.ps1'
Register-LazyCommand -Name zj                -SourceFile 'zj.ps1'
Register-LazyCommand -Name kustomize            -SourceFile 'kustomize.ps1'
Register-LazyCommand -Name kust                 -SourceFile 'kustomize.ps1'
Register-LazyCommand -Name Get-TailscalePrimary -SourceFile 'Get-TailscalePrimary.ps1'
Set-Alias symlink Invoke-Symlink

# bat output style
$env:BAT_STYLE = "changes,header,numbers,snip"

# ripgrep config
$env:RIPGREP_CONFIG_PATH = Join-Path $script:DotfilesRoot 'rg\.ripgreprc'

# fzf defaults
$env:FZF_DEFAULT_OPTS = '--layout=reverse'
$env:FZF_DEFAULT_COMMAND = 'fd --type f --hidden --follow --exclude={.git,.idea,.sass-cache,node_modules,build,.rustup,.cache}'

# zellij custom config path
$env:ZELLIJ_CONFIG_DIR = Join-Path $script:DotfilesRoot 'zellij'

# switch EDITOR to nvim when installed
if (Get-Command nvim -CommandType Application -ErrorAction SilentlyContinue) {
    $env:EDITOR = 'nvim'
}

$OutputEncoding = [console]::InputEncoding = [console]::OutputEncoding = New-Object System.Text.UTF8Encoding

Set-Alias -Name cd -Value cd2 -Option AllScope
$Env:CDPATH = ".;C:\Users\francesco\Code"

# Lazy-load prompt module and Terminal-Icons on first render.
# Saves ~600ms+ at startup; one-time delay before first prompt.
function prompt {
    # Initialize fnm on first prompt render so Node global executables are
    # available before the first interactive command, without adding fnm env
    # work to every PowerShell process startup.
    if (Get-Command fnm -CommandType Application -ErrorAction SilentlyContinue) {
        . (Join-Path $script:FunctionsRoot 'fnm.ps1')
        Initialize-Fnm
    }
    Import-Module (Join-Path $script:ModulesRoot 'pirafrank') -Force
    Import-Module Terminal-Icons -ErrorAction SilentlyContinue
    Remove-Item function:global:prompt -Force -ErrorAction SilentlyContinue
    # Initialize zoxide after pirafrank's prompt is loaded so its hook wraps
    # the real prompt instead of getting deleted by Remove-Item above.
    if (Get-Command zoxide -ErrorAction SilentlyContinue) {
        $global:__zoxide_hooked = 0
        Invoke-Expression (& { (zoxide init powershell | Out-String) })
    }
    # Register PSFzf lazy key handlers on first prompt render so PSReadLine
    # isn't autoloaded during non-interactive pwsh invocations (~260ms saved).
    if (-not $script:PsFzfHandlersRegistered) {
        $script:PsFzfHandlersRegistered = $true
        Set-PSReadLineKeyHandler -Key 'Ctrl+t' -ScriptBlock { _InitPsFzf; Invoke-FzfProvider }
        Set-PSReadLineKeyHandler -Key 'Ctrl+r' -ScriptBlock { _InitPsFzf; Invoke-FzfReverseHistoryProvider }
        Set-PSReadLineKeyHandler -Key Tab      -ScriptBlock { _InitPsFzf; Invoke-FzfTabCompletion }
    }
    prompt
}

# Lazy-load PSFzf on first use of Ctrl+T, Ctrl+R, or Tab.
# Saves ~450ms at startup; one-time delay on first fzf keypress.
function _InitPsFzf {
    Import-Module PSFzf -ErrorAction SilentlyContinue
    Set-PsFzfOption -PSReadlineChordProvider 'Ctrl+t' `
        -PSReadlineChordReverseHistory 'Ctrl+r'
    Set-PSReadLineKeyHandler -Key Tab -ScriptBlock { Invoke-FzfTabCompletion }
    Remove-Item function:_InitPsFzf -ErrorAction SilentlyContinue
}

#
# Windows-only
#
if ($env:OS -like "*Windows*") {

    Set-Alias -Name eden -Value 'EdenExplorer.exe' -Option AllScope -Force

    Register-LazyCommand -Name Invoke-Here -SourceFile 'Invoke-Here.ps1'
    Set-Alias here Invoke-Here

    Register-LazyCommand -Name Invoke-Tere -SourceFile 'Invoke-Tere.ps1'
    Set-Alias tere Invoke-Tere

    Register-LazyCommand -Name java8 -SourceFile 'java.ps1'
    Register-LazyCommand -Name java11 -SourceFile 'java.ps1'
    Register-LazyCommand -Name java16 -SourceFile 'java.ps1'
    Register-LazyCommand -Name java17 -SourceFile 'java.ps1'
    Register-LazyCommand -Name java21 -SourceFile 'java.ps1'
    Register-LazyCommand -Name java25 -SourceFile 'java.ps1'

    # Lazy-load Chocolatey tab-completion on first 'choco' call.
    $global:_chocoProfile = "$env:ChocolateyInstall\helpers\chocolateyProfile.psm1"
    if (Test-Path $global:_chocoProfile) {
        function choco {
            Remove-Item function:choco -ErrorAction SilentlyContinue
            Import-Module $global:_chocoProfile
            choco @args
        }
    }

    # ~/bin is symlinked to dotfiles/Windows/bin by install_dotfiles.ps1.
    # Prepend only if the symlink exists and is not already on PATH.
    $binLink = Join-Path $env:USERPROFILE 'bin'
    if ((Test-Path $binLink) -and $env:Path -notlike "*$binLink*") {
        $env:Path = "$binLink$([IO.Path]::PathSeparator)$env:Path"
    }

    # Put pyenv-win ahead of standalone Python installations and WindowsApps.
    $pyenvRoot = if ($env:PYENV_ROOT) { $env:PYENV_ROOT } else {
        Join-Path $env:USERPROFILE '.pyenv\pyenv-win'
    }
    if (Test-Path -LiteralPath (Join-Path $pyenvRoot 'bin\pyenv.bat')) {
        $pyenvPaths = @((Join-Path $pyenvRoot 'bin'), (Join-Path $pyenvRoot 'shims'))
        $otherPaths = $env:Path -split ';' | Where-Object {
            $_.TrimEnd('\') -notin $pyenvPaths
        }
        $env:Path = ($pyenvPaths + $otherPaths) -join ';'
    }
}

# Lazy-load fnm on first Node-related command.
if (Get-Command fnm -ErrorAction SilentlyContinue) {
    foreach ($cmd in 'node', 'npm', 'npx', 'pnpm', 'yarn', 'corepack', 'fnm') {
        Register-LazyFnmCommand -Name $cmd
    }
}

# only initialize conda if no virtualenv is active and python is not managed by pyenv-win
# if ($IsWindows -and -not $env:VIRTUAL_ENV) {
#     $pythonPath = (Get-Command python -ErrorAction SilentlyContinue).Source
#     if ($pythonPath -and $pythonPath -like "*AppData\Local\Programs\Python*") {
#       If (Test-Path "C:\Users\francesco\anaconda3\Scripts\conda.exe") {
#           (& "C:\Users\francesco\anaconda3\Scripts\conda.exe" "shell.powershell" "hook") | Out-String | ?{$_} | Invoke-Expression
#       }
#     }
# }
