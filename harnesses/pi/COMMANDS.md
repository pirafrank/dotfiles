# Pi Extension Commands

Slash commands registered or aliased by the extensions in [`extensions/`](extensions/).

| Command | Arguments | Source | Description |
| --- | --- | --- | --- |
| `/permissions` | `[auto\|accept-edits\|scoped\|confirm-changes\|confirm-all]` | [`extensions/harness/permissions.ts`](extensions/harness/permissions.ts) | Choose the permission policy for the current session and save it as your default for future interactive sessions (`~/.pi/agent/harness-permissions.json`). Opens an interactive picker when called without arguments. |
| `/routing-stats` | — | [`extensions/interactive-router/index.ts`](extensions/interactive-router/index.ts) | Show summary statistics (totals, escalation rate, fallbacks, tier/category/model counts, and top reasons) from `~/.pi/agent/state/harness/routing_log.jsonl`. |
| `/cost` | `[all\|today\|week\|month\|session\|provider] [days <n>] [provider]` | [`extensions/cost/index.ts`](extensions/cost/index.ts) | Show token usage and cost across sessions (from `PI_CODING_AGENT_SESSION_DIR` or `~/.pi/agent/sessions`) or for the current session, broken down by provider and model. Opens a fuzzy interactive picker when called without arguments (and a fuzzy provider picker for `provider`, e.g., `/cost week provider`). |
| `/providers` | `[provider-id]` | [`extensions/provider-toggle/index.ts`](extensions/provider-toggle/index.ts) | Toggle a model provider on or off and remember its `/scoped-models` selections across sessions. Opens an interactive picker when called without arguments. |
| `/clean-copy` | `[on\|off]` | [`extensions/clean-copy/index.ts`](extensions/clean-copy/index.ts) | Toggle stripping one leading space per line from fullscreen mouse selections (or print the current state when called without arguments). |
| `/exit` | — | [`extensions/aliases/index.ts`](extensions/aliases/index.ts) | Alias for `/quit` (defined in [`extensions/aliases/aliases.json`](extensions/aliases/aliases.json)); registered as a command so it appears in the `/` menu. |
| `/clear` | — | [`extensions/aliases/index.ts`](extensions/aliases/index.ts) | Alias for `/new` (defined in [`extensions/aliases/aliases.json`](extensions/aliases/aliases.json)); registered as a command so it appears in the `/` menu. |
| `/orca-model` | `<provider/id>` | [`extensions/orca-agent-status.ts`](extensions/orca-agent-status.ts) | Switch the model selected in Orca (registered only when running in an OMP runtime). |

## Permission policies (`/permissions`)

- **`auto`**: Allow tool calls and shell commands without prompting, except system privilege escalation (`sudo`, `su`, `doas`, `systemctl`, `mkfs`, `shutdown`, `reboot`, etc.) and sensitive credentials (`.ssh`, `.aws`, `.gnupg`, `auth.json`, `credentials`, `*.pem`, `*.key`).
- **`accept-edits`** *(default for interactive sessions)*: Allow reads, workspace edits, and local shell commands including variable/command expansions; ask for risky, external, or out-of-scope operations.
- **`scoped`** *(default for non-interactive delegates)*: Allow local commands, chains, and pipelines inside the current directory and `/add-dir` roots; ask outside them or for protected/ambiguous operations.
- **`confirm-changes`**: Ask before every shell command or file change; reads still follow the scoped policy.
- **`confirm-all`**: Ask before every tool call, including reads and orchestration.
