Do **not** run these on your daily workstation — the playbook installs system packages, modifies `~/.config`, adds the user to the `docker` group, and writes into `~/dotfiles` assumptions. Use disposable VMs/snapshots or throwaway WSL distros.

## 1. Static validation (any throwaway checkout)

```sh
cd ~/dotfiles/ansible

python3 - <<'PY'
import glob, yaml
for f in glob.glob('**/*.yml', recursive=True):
    list(yaml.safe_load_all(open(f)))
print("YAML OK")
PY

ansible-playbook --syntax-check site.yml
ansible-playbook --syntax-check playbooks/dotfiles.yml
ansible-playbook --syntax-check playbooks/software.yml
ansible-playbook --syntax-check playbooks/verify.yml
ansible-playbook --syntax-check playbooks/workstation.yml

ansible-playbook site.yml --list-tags
ansible-playbook site.yml --list-tasks
```

Use `ansible-core >= 2.18` in the test environment if possible; also test the oldest supported version you care about (2.13 emits a `pirafrank.poof` warning).

## 2. Linux test matrix (snapshot before each run)

Recommended: fresh **Ubuntu 24.04** and **Debian 12/13** VM or WSL2 distro, non-root user with sudo. Clone to `~/dotfiles`:

```sh
cd ~
git clone <your-dotfiles-url> dotfiles
cd dotfiles/ansible
ansible-galaxy collection install -r requirements.yml
```

### 2a. Preflight / check mode

On a throwaway VM, configure passwordless sudo or pass `-K`:

```sh
ansible-playbook site.yml --check --diff
ansible-playbook site.yml --check --tags base,dotfiles
ansible-playbook site.yml --check --tags software   # may stop at sudo prompt
```

Inspect output: it should show which packages/tools would be installed and which configs would be linked or backed up. Some mutating shell tasks are skipped in check mode — that is expected.

### 2b. Full provisioning

```sh
ansible-playbook site.yml
```

Expected:
- `PLAY RECAP` ends with `failed=0`
- prompt for sudo if not passwordless

After completion verify:

```sh
# checkhealth gate (also run as its own playbook)
ansible-playbook playbooks/verify.yml

checkhealth -c ~/dotfiles/checkhealth/config.yml
```

Expected exit code `0` and no missing entries.

### 2c. Idempotency (important)

Run the same play again on the same VM:

```sh
ansible-playbook site.yml
```

Expected: `changed=0` on the second run. Investigate any `changed` task.

Also confirm the playbook did not modify tracked dotfiles through symlinked rc files:

```sh
cd ~/dotfiles
git status --short
git diff
```

Expected: clean working tree. This catches any installer accidentally writing through `~/.zshrc`/`~/.bashrc`.

### 2d. Symlink and backup behaviour

```sh
ls -l ~/.zshrc ~/.bashrc ~/.config/nvim/init.vim ~/.config/zellij/config.kdl

# find backup files created for pre-existing config
find "$HOME" -maxdepth 4 -name '*.bkp.*' 2>/dev/null

# verify all links resolve
find "$HOME" -maxdepth 4 -type l -lname "$HOME/dotfiles/*" -print

# interactive shell + aliases/functions
zsh -ic 'echo $PATH; type z; type nvm; type lg; type erd; echo OK'
```

Then test conflict handling: in a disposable VM remove a symlink and replace it with a regular file, rerun `playbooks/dotfiles.yml`, and confirm it becomes `.bkp.YYYYMMDD_HHMMSS` and the symlink is restored.

### 2e. Functional checks

```sh
# tools resolve from a clean shell
zsh -ic '
  for c in zsh bash fzf git lazygit eza rg fd bat gpg delta zoxide erd gh \
           git-crypt just xclip rtk jq yq xq tar zip unzip rsync curl wget \
           htop atop ssh mosh lua checkhealth wtfutil poof vault-conductor \
           hc pi agy claude codex jcode herdr-app vim nvim code tmux zellij yazi lf lazydocker \
           pyenv jenv rustup goenv rvm tfenv node npm pnpm python java \
           rustc cargo go ruby mvn gopls wasmtime wasmer \
           cargo-binstall cargo-add cargo-install-update cargo-msrv cargo-chef \
           cargo-deny cargo-get cargo-semver-checks cargo-outdated \
           wrangler vercel terraform docker alacritty wezterm rio; do
    command -v "$c" >/dev/null || echo "MISSING: $c"
  done
'

# fonts
ansible-playbook playbooks/verify.yml --tags fonts
fc-list | grep -Ei 'JetBrainsMono Nerd Font|MesloLGS Nerd Font' | head

# versions from managers
zsh -ic 'python --version; node --version; npm --version; pnpm --version; java -version; go version; ruby --version; terraform version; rustc --version; cargo --version'

# docker
docker --version
sudo systemctl is-active docker || true       # systemd hosts only
id -nG | grep -w docker || true
# log out/in (or newgrp docker) before testing non-root docker use
```

### 2f. Verify-gate negative test

On a disposable VM or using a temporary checkhealth config:

```sh
# Confirm verify fails when a checked tool is missing
mv ~/.local/bin/hc ~/.local/bin/hc.off
ansible-playbook playbooks/verify.yml; echo "exit=$?"   # expect non-zero
mv ~/.local/bin/hc.off ~/.local/bin/hc

# Confirm override works
ansible-playbook playbooks/verify.yml \
  -e verify_fail_on_missing=false \
  -e verify_ignore_missing='["hc"]'
```

Also test:

```sh
ansible-playbook playbooks/verify.yml -e verify_check_fonts=false
ansible-playbook playbooks/verify.yml -e verify_with_versions=true
```

### 2g. Partial-play / tag tests (use fresh snapshots)

```sh
ansible-playbook playbooks/dotfiles.yml   # on a clean VM: config links + extras only
ansible-playbook playbooks/software.yml   # software only, no config links
ansible-playbook site.yml --tags poof
ansible-playbook site.yml --tags system
ansible-playbook site.yml --tags languages
ansible-playbook site.yml --tags fonts
ansible-playbook site.yml --tags ai
ansible-playbook site.yml --tags docker
ansible-playbook site.yml --tags vscode
ansible-playbook site.yml --tags dotfiles
```

Test switches too:

```sh
ansible-playbook playbooks/software.yml -e software_install_languages=false
ansible-playbook site.yml -e dotfiles_install_extras=false
ansible-playbook site.yml -e 'dotfiles_enabled_groups=["core"]'
ansible-playbook playbooks/verify.yml -e verify_check_fonts=false
```

### 2h. Test variable overrides

Create a temporary override in a disposable VM:

```sh
mkdir -p ~/dotfiles/ansible/inventory/host_vars
cat > ~/dotfiles/ansible/inventory/host_vars/localhost.yml <<'YAML'
software_versions:
  python: "3.12.8"
  node: "22"
YAML
ansible-playbook site.yml --check
```

Confirm templated versions change as expected.

### 2i. Reboot test

Snapshot, provision, reboot the VM, then open a fresh shell:

```sh
zsh -ic 'checkhealth -c ~/dotfiles/checkhealth/config.yml'
```

This checks default PATH loading, nvm/RVM lazy loading, and services after reboot.

### 2j. Headless profile test (fresh snapshot)

```sh
ansible-playbook site.yml -e workstation_profile=headless
ansible-playbook site.yml -e workstation_profile=headless   # expect changed=0
ansible-playbook playbooks/verify.yml

# expected: no desktop GUI packages/casks, no VS Code, no Nerd Fonts, no terminal config links
zsh -ic 'for c in alacritty wezterm rio code herdr-app; do command -v "$c" || echo "absent: $c"; done'
ls -l ~/.config/alacritty ~/.config/wezterm ~/.config/rio 2>&1 || true
ls -l ~/.local/share/fonts/JetBrainsMonoNerdFont-Regular.ttf 2>&1 || true

git -C ~/dotfiles status --short   # expect clean
```

Also verify the headless verify defaults:

- `checkhealth` reports `alacritty`, `wezterm`, `rio`, `code`, `herdr-app` as ignored (if not installed)
- `verify_ignore_missing` entries add to the headless ignored list
- `-e software_install_vscode=true` installs VS Code on Linux or macOS
- `-e software_install_fonts=true` installs fonts even in headless profile

## 3. macOS test matrix

Use a disposable macOS VM/snapshot (test Apple Silicon and Intel if possible), non-root admin user, Xcode CLT available, network enabled. Clone to `~/dotfiles`.

Test two scenarios:

1. **Homebrew already installed**
2. **Homebrew absent** — verifies bootstrap. Watch this case carefully: Homebrew’s noninteractive installer may require sudo/passwordless sudo for `/opt/homebrew` or `/usr/local`. Capture the log; if it fails, the playbook needs adjustment (e.g. run Homebrew bootstrap with `become` or preinstall Homebrew). Test both `/opt/homebrew` (arm64) and `/usr/local` (Intel).

Then run:

```sh
cd ~/dotfiles/ansible
ansible-galaxy collection install -r requirements.yml
ansible-playbook site.yml --check --diff
ansible-playbook site.yml
ansible-playbook site.yml          # expect changed=0
ansible-playbook playbooks/verify.yml

# Headless macOS check on a fresh snapshot
ansible-playbook site.yml -e workstation_profile=headless
ansible-playbook playbooks/verify.yml   # ignores alacritty/wezterm/rio/code/herdr-app, no fonts check

git -C ~/dotfiles status --short   # expect clean
ls -l ~/Library/Fonts/JetBrainsMonoNerdFont-Regular.ttf
ls -l ~/Library/Fonts/MesloLGSNerdFont-Regular.ttf
zsh -ic 'command -v code alacritty wezterm rio java python node ruby terraform docker hc pi agy claude codex jcode herdr-app'
```

Watch specifically for:
- Homebrew path detection (`/opt/homebrew/bin/brew` vs `/usr/local/bin/brew`)
- `openjdk@17` keg-only path + `jenv add/global`
- pyenv Python build flags on macOS
- RVM Ruby installation
- VS Code cask links `code` into Homebrew’s bin
- Docker formula is CLI-only; a container daemon is not installed — verify `docker --version` succeeds even though `docker ps` may fail without Docker Desktop/Colima/OrbStack

## 4. WSL2 test (optional but relevant)

Fresh Ubuntu 24.04 WSL distro:

```sh
cd ~ && git clone <your-dotfiles-url> dotfiles
cd ~/dotfiles/ansible
ansible-galaxy collection install -r requirements.yml
ansible-playbook site.yml
ansible-playbook site.yml -e dotfiles_gnupg_variant=WSL
```

Check:
- systemd-less WSL skips the Docker service task but still installs `docker.io` and the CLI
- `checkhealth` passes
- `git status` in `~/dotfiles` stays clean
- `xclip` resolves (WSLg) and `code` command works if VS Code apt repo install succeeded

## 5. What to capture if something fails

For any failure, save:
- `ansible-playbook site.yml -vvv` relevant task output
- OS release (`cat /etc/os-release` or `sw_vers`)
- `ansible --version`
- `git -C ~/dotfiles rev-parse HEAD`
- `PLAY RECAP` and the failing task’s command/args

Then roll back by discarding the VM snapshot or container; do not repair the daily workstation from test runs.
