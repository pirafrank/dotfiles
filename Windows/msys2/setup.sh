#!/usr/bin/env bash
# Setup script for the minimal MSYS2 zsh environment.
# Run once from an MSYS2 UCRT64 (or MINGW64) terminal:
#
#   bash "$USERPROFILE/dotfiles/Windows/msys2/setup.sh"
#
# What it does:
#   1. Installs pacman packages (zsh, git, curl, man, vim, tmux, git-crypt + UCRT64 bat, zoxide, fzf, fd, ag, neovim)
#   2. Clones powerlevel10k standalone to ~/powerlevel10k
#   3. Creates ~/.zshrc -> this repo's Windows/msys2/zshrc
#   4. Creates ~/.p10k.zsh -> this repo's zsh/common/p10k.zsh (reuse existing)
#
# To make zsh the default shell for an environment, add this line to its .ini
# file (e.g. C:\msys64\ucrt64.ini):
#   SHELL=/usr/bin/zsh

set -euo pipefail

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
info()  { printf '\e[34m[info]\e[0m  %s\n' "$*"; }
ok()    { printf '\e[32m[ok]\e[0m    %s\n' "$*"; }
warn()  { printf '\e[33m[warn]\e[0m  %s\n' "$*"; }
err()   { printf '\e[31m[error]\e[0m %s\n' "$*" >&2; }

# Native symlinks need Developer Mode (or admin). Without this MSYS2 silently
# makes a *copy* on "ln -s", which then never follows the repo.
export MSYS=winsymlinks:nativestrict

# link_file SRC DEST — idempotent: no-op if already correct, otherwise back up
# whatever is at DEST (timestamped) and link. Falls back to copy if symlinks
# are not permitted.
link_file() {
  local src="$1" dest="$2"
  if [[ -L "$dest" && "$(readlink "$dest")" == "$src" ]]; then
    ok "$dest already linked"; return 0
  fi
  if [[ -f "$dest" && ! -L "$dest" ]] && cmp -s "$src" "$dest"; then
    ok "$dest already up to date (plain copy)"; return 0
  fi
  if [[ -e "$dest" || -L "$dest" ]]; then
    if [[ -L "$dest" ]]; then
      rm "$dest"
    else
      mv "$dest" "${dest}.bak.$(date +%Y%m%d_%H%M%S)"
      warn "Backed up existing $(basename "$dest")"
    fi
  fi
  if ln -s "$src" "$dest" 2>/dev/null; then
    ok "$dest -> $src"
  else
    cp "$src" "$dest"
    warn "Symlinks not permitted (enable Developer Mode); copied $dest instead"
  fi
}

# ---------------------------------------------------------------------------
# Resolve dotfiles path
# USERPROFILE is set by MSYS2 from the Windows environment.
# cygpath converts it to a POSIX path usable inside MSYS2.
# ---------------------------------------------------------------------------
if [[ -z "${USERPROFILE:-}" ]]; then
  err "USERPROFILE is not set. Are you running this inside MSYS2?"
  exit 1
fi
DOTFILES="$(cygpath -u "$USERPROFILE")/dotfiles"

if [[ ! -d "$DOTFILES" ]]; then
  err "Dotfiles directory not found at: $DOTFILES"
  err "Clone your dotfiles repo to %USERPROFILE%\\dotfiles first."
  exit 1
fi
info "Dotfiles found at: $DOTFILES"

# ---------------------------------------------------------------------------
# 1. Install pacman packages
# ---------------------------------------------------------------------------
info "Installing packages via pacman..."

# Core packages (MSYS runtime) — fail loudly if any are missing
PACKAGES=(
  zsh
  git
  curl
  man-db
  vim
  tmux
  git-crypt
)

# Native UCRT64 packages. $MINGW_PACKAGE_PREFIX is set by the MSYS2 env
# (e.g. mingw-w64-ucrt-x86_64). Falls back to UCRT64 outside a MinGW shell.
PREFIX="${MINGW_PACKAGE_PREFIX:-mingw-w64-ucrt-x86_64}"
NATIVE_PACKAGES=(bat zoxide fzf fd ag neovim)

# Not packaged for MSYS2: lazygit -> install with Scoop (scoop install lazygit)

pacman -S --needed --noconfirm "${PACKAGES[@]}"

for pkg in "${NATIVE_PACKAGES[@]}"; do
  if pacman -Si "${PREFIX}-${pkg}" &>/dev/null; then
    pacman -S --needed --noconfirm "${PREFIX}-${pkg}"
  else
    warn "${PREFIX}-${pkg} not found in current repos — skipping"
  fi
done

ok "Packages installed."

# ---------------------------------------------------------------------------
# 2. Install powerlevel10k standalone
# ---------------------------------------------------------------------------
P10K_DIR="$HOME/powerlevel10k"
if [[ -d "$P10K_DIR/.git" ]]; then
  info "powerlevel10k already installed at $P10K_DIR â€” updating..."
  git -C "$P10K_DIR" pull --rebase --autostash || warn "p10k update failed (offline?) — keeping current copy"
else
  [[ -e "$P10K_DIR" ]] && mv "$P10K_DIR" "${P10K_DIR}.bak.$(date +%Y%m%d_%H%M%S)"
  info "Cloning powerlevel10k to $P10K_DIR..."
  git clone --depth=1 https://github.com/romkatv/powerlevel10k.git "$P10K_DIR"
fi
ok "powerlevel10k ready."

# ---------------------------------------------------------------------------
# 3. Symlink ~/.zshrc
# ---------------------------------------------------------------------------
link_file "$DOTFILES/Windows/msys2/zshrc" "$HOME/.zshrc"

# ---------------------------------------------------------------------------
# 4. Symlink ~/.p10k.zsh (reuse the full dotfiles p10k config)
# p10k silently hides segments for tools that are not installed,
# so the existing config works without modification on MSYS2.
# ---------------------------------------------------------------------------
link_file "$DOTFILES/zsh/common/p10k.zsh" "$HOME/.p10k.zsh"

# ---------------------------------------------------------------------------
# Done
# ---------------------------------------------------------------------------
echo ""
ok "Setup complete. Run: exec zsh"
echo ""
echo "  To make zsh the default shell for UCRT64, add this line to"
echo "  C:\\msys64\\ucrt64.ini (adjust path if MSYS2 is installed elsewhere):"
echo ""
echo "    SHELL=/usr/bin/zsh"
echo ""
echo "  First run: p10k will prompt you to configure the prompt."
echo "  To reconfigure later: p10k configure"
echo ""
echo "  lazygit is not in the MSYS2 repos: scoop install lazygit"
echo "  Verify with: checkhealth -c \"$DOTFILES/Windows/msys2/config.yaml\" -s zsh"
