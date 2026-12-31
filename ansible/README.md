# Ansible provisioning for `dotfiles`

Provision a workstation from this repository: install the selected CLI/TUI
tools, editors, language runtimes, AI CLIs, GUI terminals, fonts, and link the
dotfiles configuration into `$HOME` — on Linux (Debian/Ubuntu) and macOS.

Two profiles are supported:

- `desktop` (default): full local workstation, including GUI terminals, VS Code,
  Nerd Fonts, and terminal config symlinks
- `headless`: CLI/TUI tools, editors, multiplexers, language toolchains, AI CLIs,
  Docker, and dotfiles core — no GUI terminals, VS Code, Nerd Fonts, or terminal
  config symlinks

The Ansible tree is idempotent and keeps the existing `install.sh` /
`setups/*.sh` scripts as the reference for platform details. Software
selection follows `~/dotfiles/checkhealth/config.yml`, and the final play runs
`checkhealth` plus a Nerd Font verification step.

## Getting started

Clone the repository at `~/dotfiles` (several shell configs and helper scripts
hardcode that path), then run:

```sh
cd ~/dotfiles/ansible
ansible-galaxy collection install -r requirements.yml
ansible-playbook site.yml
```

The play performs the full setup in this order:

1. `base` — OS check, base directories, `~/bin` symlink
2. `software` — poof, apt/Homebrew packages, languages, AI tools, fonts
3. `dotfiles` — symlink configs, git configuration, shell/TUI extras
4. `verify` — `checkhealth` report + missing-tool gate + font files check

For a headless Linux/macOS machine, select the headless profile:

```sh
ansible-playbook site.yml -e workstation_profile=headless
```

After it finishes, open a new shell (or `exec zsh`) and check:

```sh
checkhealth -c ~/dotfiles/checkhealth/config.yml
```

## Prerequisites

- **Ansible**: `ansible-playbook` and `ansible-galaxy` available on `PATH`.
  - `pirafrank.poof` upstream declares **ansible-core >= 2.18**; on older
    ansible-core (including 2.13) it emits a warning but the module/role used
    here work. Upgrading to ansible-core 2.18+ is recommended.
- **Collections**: `community.general` (macOS Homebrew) and `pirafrank.poof`
  (poof module + poof bootstrap role), installed by
  `ansible-galaxy collection install -r requirements.yml`.
- **Repository path**: `~/dotfiles` (the repo asserts this; shell configs,
  `git/git_config.sh`, terminal configs, etc. use that path).
- **Linux**: Debian/Ubuntu with `sudo` access for apt.
- **macOS**: Homebrew is bootstrapped automatically when missing
  (`software_install_homebrew: true`). Building Python/Ruby with pyenv/RVM
  requires the Xcode Command Line Tools (Homebrew installation handles this).
- **Network access** to GitHub releases, Homebrew, and official installers.
- **Optional `GITHUB_TOKEN`**: exported in the environment to avoid GitHub API
  rate limits when poof or the language installers query releases.
- **Disk/time**: installing toolchains (Python, Go, Ruby, Rust, cargo plugins)
  can take a while on a fresh machine.

## Layout

```text
ansible/
├── ansible.cfg
├── requirements.yml
├── README.md
├── inventory/
│   ├── local.yml                  # local connection + interpreter
│   └── group_vars/all/
│       ├── main.yml               # home, dotfiles, and poof paths
│       └── software.yml           # full software/version/font selection
├── site.yml                       # full workstation play
├── playbooks/
│   ├── dotfiles.yml               # link dotfiles only (no software installs)
│   ├── software.yml               # install selected software only
│   ├── verify.yml                 # checkhealth + font verification only
│   └── workstation.yml            # alias importing site.yml
└── roles/
    ├── base/
    │   ├── defaults/main.yml      # base directories, ~/bin symlink
    │   └── tasks/main.yml
    ├── software/
    │   ├── defaults/main.yml      # root paths, VS Code arch map
    │   └── tasks/
    │       ├── main.yml           # task orchestration + tags
    │       ├── poof.yml           # poof bootstrap + poof packages
    │       ├── Debian.yml         # apt packages + lua symlink
    │       ├── Darwin.yml         # Homebrew formulae/casks
    │       ├── neovim.yml         # Neovim official release .tar.gz
    │       ├── vscode.yml         # VS Code apt repo (Linux) / cask (macOS)
    │       ├── docker.yml         # Docker Engine + group/service
    │       ├── languages.yml      # pyenv/jenv/goenv/nvm/rustup/RVM/tfenv
    │       ├── cloud.yml          # wrangler + vercel (npm)
    │       ├── ai.yml             # hc, pi, agy, claude, codex, jcode, herdr-app
    │       ├── fonts.yml          # JetBrainsMono + Meslo Nerd Fonts
    │       └── ...
    ├── dotfiles/
    │   ├── defaults/main.yml      # enabled groups, directories, PATH
    │   ├── vars/main.yml          # symlink catalog by group
    │   └── tasks/
    │       ├── main.yml           # backup + link + git config
    │       └── extras.yml         # Prezto/zplug/tmux/yazi/zellij/gh
    └── verify/
        ├── defaults/main.yml      # checkhealth options and PATH entries
        └── tasks/
            ├── main.yml
            ├── checkhealth.yml    # run checkhealth, parse JSON, fail if missing
            └── fonts.yml          # verify font marker files
```

## Running playbooks

Always run from `~/dotfiles/ansible` (or pass the inventory/config explicitly):

```sh
cd ~/dotfiles/ansible

# Full workstation setup
ansible-playbook site.yml

# Link dotfiles/configs only
ansible-playbook playbooks/dotfiles.yml

# Install/update selected software only
ansible-playbook playbooks/software.yml

# Verify commands, aliases, functions, and fonts
ansible-playbook playbooks/verify.yml

# Same as site.yml
ansible-playbook playbooks/workstation.yml
```

### Tags

`site.yml` exposes tags for partial runs:

| Tag | Scope |
| --- | --- |
| `base` | OS check, base directories, `~/bin` symlink |
| `software` | Everything installed by the software role |
| `poof` | poof bootstrap + `software_poof_packages` |
| `system` | apt packages (Debian) / Homebrew formulae + casks (macOS) |
| `nvim` | Neovim official release tarball to `/opt` + `/usr/local/bin/nvim` |
| `vscode` | Install VS Code (apt repo on Linux, cask on macOS) |
| `docker` | Docker Engine installation and user group on Debian/Ubuntu |
| `languages` | pyenv, jenv, goenv, nvm, rustup + cargo plugins, RVM, tfenv, gopls |
| `cloud` | wrangler and vercel global npm CLIs |
| `ai` | `hc`, `pi`, `agy`, `claude`, `codex`, `jcode`, and desktop-only `herdr-app` |
| `fonts` | JetBrainsMono and Meslo Nerd Fonts (desktop profile by default) |
| `dotfiles` | Symlinks, backups, git config, shell/TUI extras |
| `verify` | checkhealth and font verification |

Examples:

```sh
ansible-playbook site.yml --tags poof
ansible-playbook site.yml --tags languages,fonts
ansible-playbook site.yml --tags dotfiles
ansible-playbook site.yml --tags verify
ansible-playbook site.yml --list-tags
ansible-playbook site.yml --list-tasks
```

### Check mode

Read-only checks can be run with `--check`. Note that apt tasks requiring
`sudo` may still fail on a host without passwordless sudo:

```sh
ansible-playbook site.yml --check --tags base,dotfiles
ansible-playbook site.yml --check --tags software   # may stop at sudo prompt
ansible-playbook playbooks/verify.yml --check
```

## Software selection

All package/version choices live in
`inventory/group_vars/all/software.yml`.

### User-space tools via poof

Installed through `pirafrank.poof.poof` (`state: present`):

fzf, lazygit, eza, erdtree (`erd`), ripgrep (`rg`), fd, bat, delta, zoxide, yq,
gh, rtk, just, xq, ipinfo, checkhealth, wtfutil, vault-conductor, zellij, yazi,
lf, lazydocker, wasmtime, wasmer.

`roles/software/tasks/poof.yml`:

- uses an existing `poof` on `PATH` when present;
- otherwise bootstraps poof in `~/.local/bin` through
  `pirafrank.poof.setup` with `poof_configure_path: false` (so the role never
  edits the symlinked `~/.zshrc` — `zsh_env` already adds `POOF_ROOT/bin`);
- installs each slug with `pirafrank.poof.poof`, using `GITHUB_TOKEN` if set.

`poof` installs binaries under:

- Linux: `~/.local/share/poof/bin`
- macOS: `~/Library/Application Support/poof/bin`

### System packages

**Debian/Ubuntu (`software_apt_packages`)**

- shell/CLI basics: `zsh`, `bash`, `git`, `gnupg`, `git-crypt`, `xclip`, `jq`,
  `tar`, `zip`, `unzip`, `rsync`, `curl`, `wget`, `htop`, `atop`,
  `openssh-client`, `mosh`, `lua5.4`, `tmux`, `vim`, `fontconfig`
- Java/Maven: `openjdk-17-jdk-headless`, `maven`
- build dependencies for pyenv/RVM: `build-essential`, `autoconf`, `automake`,
  `bison`, `gawk`, `pkg-config`, `libssl-dev`, `zlib1g-dev`, `libbz2-dev`,
  `libreadline-dev`, `libsqlite3-dev`, `libffi-dev`, `liblzma-dev`, `tk-dev`,
  `libyaml-dev`, `libxml2-dev`, `libxslt1-dev`, `libcurl4-openssl-dev`,
  `libgdbm-dev`, `libncurses-dev`, `libtool`
- Python for Ansible/tooling: `python3`, `python3-pip`, `python3-venv`,
  `python3-apt`, `ca-certificates`

**Desktop-only Debian/Ubuntu (`software_apt_desktop_packages`)**

- GUI terminals: `alacritty`, `wezterm`, `rio`

On Debian/Ubuntu, if `lua` is not provided by the distribution, the role links
`~/.local/bin/lua` to `/usr/bin/lua5.4`.

**macOS (`software_brew_formulae` / `software_brew_casks` / `software_brew_desktop_casks`)**

- formulae: `zsh`, `bash`, `git`, `gnupg`, `git-crypt`, `xclip`, `jq`, `zip`,
  `unzip`, `rsync`, `curl`, `wget`, `htop`, `atop`, `mosh`, `lua`, `tmux`,
  `vim`, `openssh`, `openjdk@17`, `maven`, `docker`, and the same
  build dependencies used for pyenv/RVM
- casks: `software_brew_casks` (always installed, empty by default) and
  `software_brew_desktop_casks` (`alacritty`, `wezterm`, `rio`; desktop profile
  only). VS Code is installed by the `vscode` task on both platforms.

Homebrew is searched at `/opt/homebrew/bin/brew` (Apple Silicon) and
`/usr/local/bin/brew` (Intel), and installed non-interactively if missing and
`software_install_homebrew: true`.

### Editors and terminals

- **Vim / Neovim**: `vim` via apt/Homebrew; `nvim` from the official Neovim
  release **`.tar.gz`** (never the AppImage) extracted to
  `/opt/nvim-<platform>-<arch>` with `/usr/local/bin/nvim` symlinked to it.
  Linux `x86_64` uses the exact `nvim-linux-x86_64.tar.gz` release asset;
  `aarch64`/macOS architectures are mapped automatically. Installation is
  idempotent (skipped when `/opt/.../bin/nvim` exists); set
  `software_nvim_force_update: true` to download and replace with the latest
  release on a rerun.
- **VS Code**: controlled by `software_install_vscode` (defaults to desktop
  profile).
  - Debian/Ubuntu: Microsoft keyring at
    `/etc/apt/keyrings/microsoft.gpg`, repository in
    `/etc/apt/sources.list.d/vscode.list`, package `code`.
  - macOS: Homebrew cask `visual-studio-code`.
- **Terminals** (desktop profile only): `alacritty`, `wezterm`, `rio` plus
  matching dotfiles config symlinks:
  - `~/.config/alacritty/alacritty.toml` → platform-specific dotfiles file
  - `~/.config/wezterm/wezterm.lua`
  - `~/.config/rio/config.toml`

### Language managers and runtimes

Versions are configurable in `software_versions`:

| Tool | Manager | Default version | Notes |
| --- | --- | --- | --- |
| Python | pyenv (`~/.pyenv`) | `3.13.2` | built with pyenv; build deps installed; macOS brew flags set for OpenSSL/readline/sqlite/xz/zlib/tcl-tk |
| Java | jenv (`~/.jenv`) | `17` | JDK from apt or `openjdk@17`; `jenv add` + global version configured |
| Go | goenv (`~/.goenv`) | `1.23.0` | `goenv install -s`, global version, `gopls` via `go install` into `~/.golang/bin` |
| Node.js | nvm (`~/.nvm`, `software_nvm_version: v0.40.1`) | `24` | nvm cloned directly (no profile modification), default alias set; `pnpm` installed globally |
| Rust | rustup (`~/.cargo`) | stable | installed with `--no-modify-path`; cargo plugins in `software_cargo_plugins` |
| Ruby | RVM (`~/.rvm`) | `3.2.2` | installed with `--ignore-dotfiles`; default alias/use set |
| Terraform | tfenv (`~/.tfenv`) | `1.6.4` | `tfenv install` + `tfenv use` |

Cargo plugins installed with `cargo install` (skipped if binary already exists):

`cargo-add` (cargo-edit), `cargo-binstall`, `cargo-install-update`
(cargo-update), `cargo-msrv`, `cargo-chef`, `cargo-deny`, `cargo-get`,
`cargo-semver-checks` (`--locked`), `cargo-outdated` (`--locked`).

Node-based cloud CLIs installed globally with npm: `wrangler`, `vercel`.

### AI tools

Installed in all profiles (desktop and headless):

- `hc` (Herdr Core) — installed with `https://releases.herdr.dev/core/install.sh`
- `pi` — installed with `https://pi.dev/install.sh` using the nvm default Node
- `agy` (Antigravity CLI) — installed with
  `https://antigravity.google/cli/install.sh` under a temporary `HOME` so its
  shell-environment setup cannot modify symlinked dotfiles rc files
- `claude` (Claude Code) — installed with `https://claude.ai/install.sh`
- `codex` (Codex CLI) — installed with `https://chatgpt.com/codex/install.sh`;
  uses a temporary `HOME` while keeping `CODEX_HOME`/`CODEX_INSTALL_DIR` real so
  profile PATH edits cannot modify symlinked dotfiles rc files
- `jcode` — installed with `https://jcode.sh/install.sh`; uses a temporary
  `HOME` while keeping `JCODE_HOME`/`JCODE_INSTALL_DIR` real for the same reason
- `rtk` — installed via poof (`rtk-ai/rtk`)

Desktop profile only:

- `herdr-app` (Herdr desktop app) — installed with
  `https://releases.herdr.dev/app/install.sh`; not installed in the headless
  profile and ignored by `checkhealth` verification there. Requires a desktop
  session/Vulkan on Linux and Apple Silicon on macOS.

### Docker

- **Debian/Ubuntu**: installs `docker.io`, adds the current user to the
  `docker` group, and starts/enables `docker` when the service manager is
  `systemd`. Log out/in (or `newgrp docker`) for group membership to apply.
- **macOS**: installs the `docker` CLI formula via Homebrew. A container daemon
  (Docker Desktop, Colima, OrbStack, etc.) is still required to run containers;
  it is intentionally not installed by this playbook.

### Fonts (desktop profile)

Nerd Fonts are controlled by `software_install_fonts` (defaults to desktop
profile). They are not executables and therefore cannot be verified by
checkhealth:

- `software_nerd_fonts_version: "3.4.0"`
- `software_nerd_fonts`: `JetBrainsMono` (marker
  `JetBrainsMonoNerdFont-Regular.ttf`) and `Meslo` (marker
  `MesloLGSNerdFont-Regular.ttf`)
- archives downloaded to `~/.cache/nerd-fonts`
- installed to `~/.local/share/fonts` (Linux) or `~/Library/Fonts` (macOS)
- `fc-cache -f` runs on Linux when new fonts are extracted

The verify role checks both marker files directly and fails with the missing
file names if extraction did not happen.

## Dotfiles installation behaviour

`roles/dotfiles/tasks/main.yml`:

1. Asserts the repository is at `~/dotfiles`.
2. Creates required config/data directories (`~/.config/...`,
   `~/.vim/swap|backups|undo`, `~/.config/nvim/swap|backups|undo`,
   `~/.tmux/plugins`, `~/.local/share/...`, etc.; modes `0700` for private
   editor/swap directories).
3. For every selected symlink:
   - if the destination is already the desired symlink, leaves it unchanged;
   - otherwise moves the existing file/directory/symlink to
     `<destination>.bkp.YYYYMMDD_HHMMSS`;
   - creates the symlink to the repository file/directory.
4. Runs `git/git_config.sh` when `git` is available.
5. Runs shell/TUI extras when `dotfiles_install_extras: true`.

### Linked config groups

Controlled by `dotfiles_enabled_groups` (always) and
`dotfiles_desktop_groups` (only desktop profile) in
`roles/dotfiles/defaults/main.yml`:

| Group | Profile | Contents |
| --- | --- | --- |
| `core` | all | bash rc/aliases, inputrc, editorconfig, gitignore_global, fzf, gpg, zsh rc files, `.zpreztorc`, `.zsh_user_themes`, `.p10k.zsh` |
| `editors` | all | `.vimrc`, `~/.vim/colors`, `~/.config/nvim/init.vim`, `~/.config/nvim/lua` |
| `multiplexers` | all | `.tmux.conf`, zellij `config.kdl`, `layouts/`, `themes/` |
| `tools` | all | htop, lazygit, lf, yazi, erdtree, wtf, herdr-core config |
| `terminals` | desktop only | alacritty, wezterm, rio configs |

Links for unselected tools (fish, helix, mc, nushell, xplr, gama, television,
neofetch, herdr TUI, etc.) are not created by Ansible.

### Extras (`roles/dotfiles/tasks/extras.yml`)

- creates `~/.zsh_custom_pre` and `~/.zsh_custom` if absent (never overwrites)
- clones Prezto (`~/.zprezto`, recursive) and prezto-contrib
  (`~/.zprezto/contrib`)
- clones zplug (`~/.zplug`) and installs `zplug/zplug`, `wfxr/forgit`, and
  `k4rthik/git-cal`
- runs `gh/gh_config.sh` when `gh` is available
- clones tmux TPM (`~/.tmux/plugins/tpm`) and installs plugins via TPM when
  `tmux` is available
- clones the yazi `tokyo-night.yazi` flavor into
  `~/.config/yazi/flavors/tokyo-night.yazi`
- downloads zellij plugins (`zellij_forgot.wasm`, `room.wasm`,
  `zellij-jump-list.wasm`, `zellij-what-time.wasm`) into
  `~/.config/zellij/plugins`

Set `dotfiles_install_extras: false` to skip these integrations.

## Verification

`roles/verify/tasks/checkhealth.yml`:

1. Resolves the nvm default Node bin directory.
2. Builds an explicit PATH including poof, `~/.local/bin`, `~/.cargo/bin`,
   pyenv/jenv/goenv shims, `~/.golang/bin`, `~/.tfenv/bin`, RVM Ruby dirs,
   pnpm, Homebrew paths, and the existing `PATH`.
3. Runs:
   ```sh
   checkhealth -c ~/dotfiles/checkhealth/config.yml --no-pager -e json -s zsh --no-version
   ```
4. Reports totals, missing entries, and ignored missing entries.
5. Fails on any remaining missing entry by default.

Useful overrides:

```sh
# Non-failing report
ansible-playbook playbooks/verify.yml -e verify_fail_on_missing=false

# Ignore intentionally excluded tools
ansible-playbook playbooks/verify.yml -e 'verify_ignore_missing=["swift"]'

# Also probe tool versions (slower)
ansible-playbook playbooks/verify.yml -e verify_with_versions=true

# Skip Nerd Font file verification
ansible-playbook playbooks/verify.yml -e verify_check_fonts=false

# Require checkhealth to exist (fail otherwise)
ansible-playbook playbooks/verify.yml -e verify_require_checkhealth=true
```

In the headless profile, verify automatically ignores the desktop-only commands
`alacritty`, `wezterm`, `rio`, `code`, and `herdr-app` (see
`verify_headless_ignore_missing` in `roles/verify/defaults/main.yml`).
User-provided `verify_ignore_missing` entries are merged with that headless
list.

Other verify variables are in `roles/verify/defaults/main.yml`:
`verify_enabled`, `verify_checkhealth_bin`, `verify_checkhealth_config`,
`verify_shell`, `verify_extra_paths`.

`checkhealth/config.yml` is the single source of truth for the command, alias,
and function list. Fonts are checked separately by `roles/verify/tasks/fonts.yml`.

## Customization

Override variables with `-e` or create `inventory/host_vars/localhost.yml`:

```yaml
# inventory/host_vars/localhost.yml
software_versions:
  python: "3.12.8"
  node: "22"
  go: "1.23.0"
  ruby: "3.3.6"
  terraform: "1.9.8"
```

Common switches in `inventory/group_vars/all/software.yml`:

| Variable | Default | Purpose |
| --- | --- | --- |
| `workstation_profile` | `desktop` | `desktop` or `headless` |
| `software_profile_is_desktop` | derived | `true` for desktop, `false` for headless |
| `software_manage_poof` | `true` | Bootstrap poof and install poof packages |
| `software_install_homebrew` | `true` | Bootstrap Homebrew on macOS when missing |
| `software_install_vscode` | desktop profile | Install VS Code (apt repo on Linux, cask on macOS) |
| `software_install_nvim` | `true` | Install Neovim from the official `.tar.gz` release |
| `software_nvim_force_update` | `false` | Re-download latest Neovim and replace `/opt/nvim-*` |
| `software_install_docker` | `true` | Install Docker Engine on Debian/Ubuntu |
| `software_install_languages` | `true` | Install language managers/runtimes and cloud npm CLIs |
| `software_install_ai` | `true` | Install `hc`, `pi`, `agy`, `claude`, `codex`, `jcode`, `rtk`, and desktop `herdr-app` |
| `software_install_fonts` | desktop profile | Install Nerd Fonts |
| `software_apt_desktop_packages` | alacritty/wezterm/rio | GUI terminal apt packages (desktop only) |
| `software_brew_desktop_casks` | alacritty/wezterm/rio | GUI terminal casks (desktop only) |
| `dotfiles_enabled_groups` | core/editors/multiplexers/tools | Always-linked config groups |
| `dotfiles_desktop_groups` | terminals | Desktop-profile-only config groups |
| `dotfiles_install_extras` | `true` | Prezto/zplug/tmux/yazi/zellij/gh extras |
| `dotfiles_configure_git` | `true` | Run `git/git_config.sh` |

To add a new poof-managed tool, append its GitHub `owner/repo` slug to
`software_poof_packages`. To add a native package, use `software_apt_packages`
/ `software_brew_formulae` for all profiles, or
`software_apt_desktop_packages` / `software_brew_desktop_casks` /
`software_brew_casks` for profile-specific installs. Then update
`checkhealth/config.yml` if the tool is a command, alias, or function you want
verified.

## Platform notes and troubleshooting

- **Linux support**: Debian/Ubuntu only; the base role fails other OS families
  with a clear message. GUI terminal apt packages live in
  `software_apt_desktop_packages` and were verified against Ubuntu 24.04
  repositories; Debian 13 is expected to have them as well. If one is
  unavailable on older releases, remove it from `software_apt_desktop_packages`
  or use the headless profile.
- **macOS support**: Homebrew formulae/casks only. Homebrew is added to the
  task PATH automatically. The playbook does not install a macOS container
  daemon (Docker Desktop/Colima/OrbStack).
- **WSL**: treated as Linux (paths use `~/.config` and `~/.local/share`). Set
  `dotfiles_gnupg_variant: WSL` to use the WSL-specific GPG config instead of
  the default Linux one.
- **`sudo: a password is required`**: run the playbook interactively (Ansible
  prompts with `-K`) or configure passwordless sudo for the user. Package
  tasks use `become: true` only on Debian/Ubuntu.
- **`checkhealth` cannot find a tool**: run `playbooks/verify.yml` with
  `verify_fail_on_missing=false` to inspect the report, then confirm the tool
  is in the PATH list in `roles/verify/defaults/main.yml` or in the expected
  toolchain directory (`~/.cargo/bin`, `~/.pyenv/shims`, `~/.nvm/versions/node/...`,
  `~/.rvm/rubies/default/bin`, poof bin, etc.).
- **GitHub API rate limits**: export `GITHUB_TOKEN` before running the playbook;
  poof, pi, and language installers use it when available.
- **Backups**: look for `<path>.bkp.YYYYMMDD_HHMMSS` files beside any config
  that previously existed. The play never deletes those backups.
- **Upgrades**: `pirafrank.poof.poof` uses `state: present`, so reruns are
  idempotent and do not upgrade existing poof tools. Run `poof update` manually
  or change the desired state if you want upgrades.
- **Ansible version warning**: `[WARNING]: Collection pirafrank.poof does not
  support Ansible version ...` is expected on ansible-core < 2.18. Bump
  ansible-core to silence it.
- **Validation tooling**: this repository has no Ansible lint pipeline; the
  git pre-commit hook only checks commit signing. Validate changes with
  `ansible-playbook --syntax-check` and `ansible-lint` if installed locally.

## Related files

- `install.sh` — legacy bootstrapper and per-feature installers
- `install.conf.yaml` — dotbot symlink configuration
- `setups/*.sh` — original setup scripts for binaries/tools
- `harnesses/install.sh` — coding-harness config links (Pi/Codex/OpenCode/universal)
- `checkhealth/config.yml` — desired command/alias/function list
- `ansible/inventory/group_vars/all/software.yml` — selected software, versions, fonts
- `ansible/roles/verify/defaults/main.yml` — verification options and PATH
