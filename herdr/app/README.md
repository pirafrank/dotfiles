# Herdr desktop app and Core configuration

This is a Windows desktop-app copy of the earlier Herdr setup, split by the
program that reads each file. `hc` (Herdr Core) owns terminal creation and its
default shell; Herdr app owns its window settings and keybindings.

## Herdr Core

On Windows, set `shell = ["pwsh.exe"]` in `%APPDATA%\herdr-core\config.toml`
(via `core/config_win.toml`) so **This PC: Windows** opens PowerShell 7, while
connecting WSL separately as a Herdr machine for Linux terminals.

`install.ps1` references `core/config_win.toml`, which sets `pwsh.exe` as
the Windows Core shell, while `install.sh` installs `core/config.toml` on Linux.

### Follow the WSL working directory in new tabs

Launching `wsl.exe` as the Windows Core shell starts Linux terminals, but in
this setup new tabs kept starting in `/mnt/c/Users/francesco` instead of the
directory selected with `cd` inside WSL. Connect WSL as a Herdr machine so a
Linux Core owns the terminals and tracks their Linux working directories.
The Windows desktop app can still display them; no SSH server is needed.

Install Core **inside a WSL terminal**:

```sh
curl -fsSL https://releases.herdr.dev/core/install.sh | sh
```

Open a new WSL terminal and verify the installation:

```sh
hc --version
```

Then run these commands in **Windows PowerShell 7** to connect the default
WSL distribution and create a space on it:

```powershell
hc machine add --via 'wsl.exe -e sh -c' --name wsl
herdr-app do space.new --machine wsl --folder /home/francesco
```

To select a particular distribution, use
`--via 'wsl.exe -d Ubuntu -e sh -c'`, replacing `Ubuntu` with its name.
The Windows Herdr installer normally installs Windows Core too. If PowerShell
cannot find `hc`, open a fresh PowerShell window to pick up the updated PATH.

In the new WSL-backed space, run `cd ~/dotfiles`, press Ctrl+Shift+T, and
check `pwd` in the new tab. It should report `/home/francesco/dotfiles`.
New tabs inherit the focused terminal's directory; with split panes, focus
the pane whose directory you want first. This setup was confirmed working.

Existing Windows-backed spaces keep their original terminals. The Windows Core
`shell` setting in `%APPDATA%\herdr-core\config.toml` (such as
`shell = ["pwsh.exe"]`) only applies to **This PC: Windows**; it does not
configure the Linux Core inside WSL. No keybinding change is needed, and
adding `--cd ~` to a Windows `wsl.exe` shell command would only set a startup
directory rather than follow later directory changes.

Sources:

- [Core installation](https://github.com/herdrdev/herdr-core#install)
- [Connect a WSL distribution without SSH](https://github.com/herdrdev/herdr-core/blob/master/docs/machines.md#use-another-way-in)
- [Create a space on a machine](https://github.com/herdrdev/herdr-app/blob/master/docs/commands.md#spacenew)
- [New tabs inherit the focused terminal's folder](https://github.com/herdrdev/herdr-app/blob/master/docs/commands.md#tabnew)
- [Windows app installation and bundled Core](https://github.com/herdrdev/herdr-app#windows)

## Herdr desktop app

The app's home is normally `%USERPROFILE%\.config\herdr-app` on Windows and
`$XDG_CONFIG_HOME/herdr-app` on Linux. `app/settings.json` and `app/keys.json`
are starter files for that directory.
The desktop app has no TUI-style prefix, so its bindings use direct shortcuts.
Ctrl+Shift+Left/Right move between tabs; Ctrl+Shift+T opens a tab; and
Ctrl+Shift+N creates a workspace. Ctrl+Shift+A opens the app's picker, while
Ctrl+Shift+[ / ] move to the previous/next agent. The app's documented
`agent.focus` command requires a terminal ID and does not offer indexed focus,
so Ctrl+1..9 cannot be assigned to agents through `keys.json`; those keys are
left unbound here. The app reloads these files while running; check for
`settings.error` or `keys.error` beside them if an edit is rejected.

Run `install.ps1` from PowerShell on Windows, or `sh install.sh` on Linux. The
shell installer also works inside WSL2 for Linux-installed Herdr components.
Both installers back up existing files with a timestamp before replacing
them, skip identical files, and leave other app-home files such as layouts and
mods alone. The shell installer installs app settings and keys under the
XDG config root; the Windows installer uses `%APPDATA%` for Core and the app's
documented `.config/herdr-app` home for the desktop app.

`keys.json` includes the desktop app's current built-in bindings along with
these custom bindings, because Herdr treats an edited keymap as user-owned on
upgrade. Review it when updating Herdr app so new built-in bindings can be
incorporated. `settings.json` stays `{}` because the app resolves `herdr-core`
through its documented search paths; the Windows Core shell choice (`pwsh.exe`)
is set separately in `%APPDATA%\herdr-core\config.toml` (via `core/config_win.toml`).
