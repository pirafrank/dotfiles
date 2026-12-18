# Agent Instructions

## Symlinks

- Never overwrite symlinks in `$HOME` (especially `~/.pi/agent/settings.json` -> `harnesses/pi/settings.json`, plus `harness.json`, `model-router.json`, `extensions/`, `~/.vimrc`, `~/.config/nvim/init.vim`, and Zsh runcoms). Edit the source files in this repo directly.

## Area Rules

- **`harnesses/pi/`**: Run `npm test && npm run check` after editing `extensions/`, `lib/`, `settings.json`, or `harness.json`. Keep `packages.lock.json` in sync with `settings.json` (`install.sh` validates both).
- **`vim/`**: `vim/.vimrc` and `vim/common/` are shared with Vim; keep Neovim-only Lua/APIs inside `vim/lua/` and `vim/plugins/`.
- **`zsh/`**: Keep `zsh/common/zsh_env` fast and safe for non-interactive shells; put interactive config/aliases/hooks in `zsh_env_interactive`, `zsh_aliases`, `chpwd.zsh`, or `zprezto/runcoms/zshrc`. Put machine-local overrides/secrets in `~/.zsh_custom_pre`, `~/.zsh_custom`, or `~/bin2`—never commit them.
- **`PowerShell/` & `Windows/`**: Maintained alongside Unix configs; keep platform-specific changes in their respective directories.
- **Formatting**: Follow `.editorconfig` (2-space default, 4-space for `*.sh`).
