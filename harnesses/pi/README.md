# Pi harness

This directory contains the machine-specific Pi settings, owned extensions,
goal/workflow configuration, pinned Node dependencies, approved package
allowlist, and installer.

## Requirements

Pi 1.5.2 requires Node.js 22.19.0 or newer.

It can be installed as managed or unmanaged install. Managed is preferred.
To do so run: `curl -fsSL <https://pi.dev/install.sh> | sh`.

Pi native managed installation will install Pi to `~/.local/bin/pi`, and remove its
npm variant, `npm uninstall -g @earendil-works/pi-coding-agent`, if installed.

## Install and remove the harness

### Install

Install the Pi CLI at version 1.5.2 or above, and make sure the shared skills
checkout exists at `~/.local/share/skills` (or set `SKILLS_SRC` to its path).

From the harness repository root, install the full Pi setup:

```bash
./pi/install.sh
```

This links skills and shared resources into `~/.pi/agent`, links the Pi settings,
harness model tiers, and extensions from this repository, installs the pinned
local dependencies with `npm ci`, and syncs the packages approved in
`packages.lock.json`. The root `./install.sh --target pi` command delegates to
the same installer.

### Remove

Uninstall owned Pi links with either:

```bash
./pi/install.sh --uninstall
./install.sh --target pi --uninstall
```

### Check

`./pi/install.sh --check` validates the approved package manifest and reports
its package specifications without installing them.

Keep credentials, Pi authentication, sessions, trust state, caches,
`node_modules`, and graph-run data outside both repositories.

## Configuration

### Models and routing

Pi's interactive default model is set in `settings.json`; workflow model tiers
and the fixed selector model are set in `harness.json`. Codemode is enabled
alongside the default tools. The local SDK is pinned to 1.5.2, so keep the
installed CLI aligned with it.

The configured default is `pi-router/auto`, provided by `pi-model-auto` and set in
[`settings.json`](settings.json):

```json
{
  "defaultProvider": "pi-router",
  "defaultModel": "auto"
}
```

`extensions/interactive-router` does not auto-switch models at startup; select
`/model harness/auto` manually when you want to use it.
Explicit CLI model choices and restored sessions retain their own selections.

The installed `pi-model-auto` package provides a separate `pi-router/auto` model.
Run `/model pi-router/auto` to use it.
Installing the package alone does not change the configured default; this
harness explicitly selects it through the settings above.
Graph nodes and delegated agents continue using the harness tiers and selector
in `harness.json`.

> [!WARNING]
> For a clean setup, keep the harness tools and workflow routing,
> disable only `extensions/interactive-router`, and use `pi-router/auto` for
> interactive routing. For now, both routers remain available; switch explicitly
> between them. Avoid `@low`, `@high`, and `@model:` prompt prefixes while using
> `harness/auto`, because pi-model-auto's input hook can process those prefixes
> even when its router is not selected.

### Provider toggles

Use `/providers` to open the provider picker. Navigate with the arrow keys,
press Enter to toggle the highlighted provider, and press Esc when finished.
Use `/providers <provider-id>` to toggle directly. Disabling a provider removes
its models from Pi's pickers and model cycling. Enabling it again restores its
previous `/scoped-models` selections in order. If you disable the provider in use,
Pi switches to another model.
Pi saves disabled providers and their scoped selections in
`provider-toggle-state/` under its agent directory and reapplies them at startup.

### Approved extension packages

[`packages.lock.json`](packages.lock.json) is the authoritative package
allowlist, and the package sources in `settings.json` must match it exactly. The installer validates
parity before syncing and accepts exact scoped npm specifications. Package
pinning does not establish compatibility of third-party extensions; verify them
interactively. Feynman 0.5.62 and pi-web-access 0.46.0 replace older packages
that triggered Pi 1.5 host-dependency warnings and Feynman's built-in
`/thinking` command conflict.

The pinned `@steveimm/pi-change-dir` package adds `/cd` for switching the active
session's working directory. Use `/cd` to show the current directory, or
`/cd <path>` to switch; paths may be relative, absolute, or start with `~`.
Run `./pi/install.sh` to sync the package to the user-level Pi installation.

The `@tian.zuo/pi-usage` package (0.5.1) shows account usage for supported
providers — OpenAI Codex, GitHub Copilot, Z.ai (GLM Coding Plan, global and
China), DeepSeek, and Xiaomi MiMo — plus a local token/cost dashboard:

- `/usage` opens a menu with current usage for every provider pi has a login
  for. A cancellable spinner runs while provider endpoints are queried (press
  `Esc` to cancel); pick **Refresh** to re-query or **Close** to dismiss. In
  non-interactive modes it prints a one-line summary.
- `/tokens` opens an interactive dashboard of the token and cost history pi
  records locally in its session files (no provider calls). It shows bar charts
  for **Today** (per hour), **Last 7 days**, **Last 30 days**, and **Month to
  date** (per day) with a token/cost headline, peak breakdown, and top-10 model
  rankings. Navigate with `←`/`→` (or `1`-`4`), scroll models with `↑`/`↓` (or
  `j`/`k`), toggle the chart metric with `Tab` (tokens ⇄ cost), rescan with
  `r`, and close with `Esc`/`q`/`Enter`. Non-interactive modes print one
  summary line per window.
- `/usage-mimo-sync` imports the Xiaomi MiMo console cookie via the Playwriter
  browser extension. It asks for consent before reading the cookie and keeps it
  in memory only; needed because MiMo balance is exposed solely by Xiaomi's
  console API, not by the `sk-` model API key.

When the active model's provider is supported, the footer shows a compact usage
meter (for example `codex 60% wk`, `deepseek ¥27.00`), refreshed at most every
five minutes. Usage is read from magpie first when installed, otherwise from the
credentials pi saved via `/login`.

The `@andrewjacop/pi-herdr` package (0.4.0) lets a primary Pi session spawn,
monitor, steer, and collect results from other AI agent CLIs (`pi`, `claude`,
`codex`, `opencode`) running in visible **Herdr TUI** (`herdr`) split panes.
It requires the `herdr` TUI binary on `PATH` (for example on Linux or WSL2).
The Windows Herdr desktop app and Herdr Core (`herdr-app`, `herdr-core`, `hc`)
are a separate runtime and do not provide `herdr`, so Windows sessions emit a
warning that `herdr` was not found on `PATH`.

Example usage on Linux/WSL2:

```sh
# Verify the TUI binary is installed and on PATH
which herdr
herdr --version

# Launch Herdr in your repo, then start pi inside a Herdr pane
cd ~/my-project
herdr
pi
```

Once inside a Herdr pane, ask Pi to delegate work in plain language—it calls
the Herdr tools behind the scenes:

- **Parallel implementation and review:**
  > Spawn a `claude` pane to review `src/auth.ts` for edge cases and a `codex`
  > pane to write unit tests in `src/auth.test.ts`. Wait for both to finish,
  > then summarize the findings and fix anything real.
- **Background refactor while you keep working:**
  > Open another `pi` pane to refactor `src/logging.ts` to structured JSON logs.
  > Let me know when it's done so I can review its summary.
- **Live supervision and steering:** Because each worker runs in a visible
  Herdr split pane, you can watch it in real time, jump in if it gets
  `blocked` waiting for input or goes off track, and let the main Pi session
  wait for and harvest its final output.

### MCP servers and private settings

Configure user-level MCP servers in `~/.pi/agent/mcp.json`. Pi also supports
project-level configuration in `.pi/mcp.json` for trusted projects. A project
`.pi/mcp.json` has the highest precedence and overrides user-level entries with
the same server name, but Pi loads it only after the project has been trusted.
The adapter is no longer declared.

This setup intentionally leaves `PI_CODING_AGENT_DIR` unset and uses symlinks
for the harness resources it owns. Keep project MCP files, credentials, and
other machine-specific configuration outside this public repository; when a
project needs `.pi/mcp.json`, use an untracked symlink to a private file so the
configuration can be selected per machine without committing it.

### Amazon Bedrock

Pi's built-in `amazon-bedrock` provider supports bearer-token authentication via
`/login` → **Amazon Bedrock** → **Bearer token** without requiring IAM access
keys or a custom provider.

Because `/login` only prompts for the bearer token, Pi falls back to each
catalog model's default endpoint region (`eu-central-1` for `eu.*` profiles,
`us-east-1` for `global.*` profiles) when `AWS_REGION` is unset. If your IAM
policy restricts Bedrock calls to a specific region (for example, `eu-south-1`),
add a scoped `env` block to the stored `amazon-bedrock` entry in
`~/.pi/agent/auth.json` (kept outside this repository):

```json
{
  "amazon-bedrock": {
    "type": "api_key",
    "key": "<your-bedrock-bearer-token>",
    "env": {
      "AWS_REGION": "eu-south-1"
    }
  }
}
```

## Runtime behavior

### Shared roles and workflows

Shared roles and workflow templates come from the skills checkout configured by
`SKILLS_SRC` (by default, `~/.local/share/skills`) through symlinks. The harness
is not fixed to a particular set of roles: adding or editing role files there
is picked up without reinstalling. Prompt text alone does not change which
roles are available or selected; workflow and routing configuration determines
which roles can be chosen or delegated. A new role may also need to be added to
the relevant workflow or routing configuration before the harness uses it.

### Interactive virtual model

Select `/model harness/auto` for per-prompt routing through the tiers, selector,
and `routing` policy in `harness.json`. Selection is manual only (there is no
startup auto-switch hook). Delegates keep their physical default and workflow
routing.

On each new user turn, `askTriage` asks `selectorModel` (`litellm/ubai-fast`)
for `{ tier, category, confidence, reason }`. Requests are escalated to
`frontier` when `category` is in `routing.hardEscalateCategories` (`security`,
`multi_file_refactor`, `architecture`). When `confidence` is below
`routing.confidenceThreshold` (`0.75`), `fast` steps up to `medium` (or
`frontier` if `medium` has no eligible models) and `medium` steps up to
`frontier`. Classification failures fall back to `routing.fallbackTier`
(`medium`); model-selection failures use the first available candidate in the
selected tier. If that tier has no available models, routing reports an error.
Thinking level defaults by tier (`fast` → `low`, `medium` → `medium`,
`frontier` → `high`), honors explicit `/thinking` overrides other than `medium`,
and clamps to what the selected model supports (`off` for non-reasoning models).
Tool continuations, retries, and compaction retain the previous physical model.
Selection adds up to two selector requests per user turn. Decisions (for both
`harness/auto` and graph `runWithTier`) are logged to
`~/.pi/agent/state/harness/routing_log.jsonl`; inspect them with
`/routing-stats`. The status bar shows `auto: <provider>/<model> (<thinkingLevel>)`
while `harness/auto` is active, and Pi displays the physical model in its footer
and transcript. Provider failures follow Pi's normal retry behavior.

### Command aliases

Edit [`extensions/aliases/aliases.json`](extensions/aliases/aliases.json) to map
existing Pi command names to aliases, without leading slashes. The shipped
`{"quit": "exit", "new": "clear"}` entry makes `exit` and `/exit` run `/quit`,
and `clear` and `/clear` run `/new`. Every alias is also registered as a Pi
command, so it appears in the `/` menu next to the built-in commands. For
example, adding `"model": "m"` enables `/m` (or `m`) and forwards any arguments
to `/model`. Use `/reload` after editing the JSON. Aliases expand once, before
Pi dispatches commands, and work with built-in and extension commands. Existing
editor customizations are preserved when the alias extension loads; another
extension that later replaces the editor may override it.

### Delegation, permissions, and extensions

See [`COMMANDS.md`](COMMANDS.md) for the full list of slash commands added by
the owned extensions in `extensions/`.

The owned extension layer provides:

- isolated specialist delegation with compact structured results;
- permission gates for destructive, external, install, and ambiguous shell work;
- goal planning through the configured planner tier, with `pi-goal` managing
  session-scoped goal state and guarded continuation;
- validated dependency graphs and bounded routed workflows, tier-constrained
  model selection, structured outcomes, persisted run state, and run-by-ID resume;
- bounded edit/review loops, deterministic outcome branches, and a constrained
  model route decision only when graph conditions leave no single route;
- shared role, skill, prompt, and charter discovery from `pirafrank/skills`.

`extensions/interactive-router` is kept separate from `extensions/harness` so
interactive routing (`harness/auto` and `/routing-stats`) can be enabled or
disabled independently in `settings.json` (for example, when using
`pi-router/auto` from `pi-model-auto`) without disabling the core harness
tools, permissions, delegation, or graph routing. Under the hood, both share
`harness.json`, `lib/model-selection.mjs`, and `lib/routing-log.mjs`.

#### Delegated agents and permissions

Direct delegation validates the final JSONL assistant response against
`schemas/node-result.schema.json` adjacent to the linked roles directory. Graph
tasks use the harness-owned `schemas/workflow-result.schema.json`, which adds
structured decisions, findings, and evidence. `harness.json` maps agent roles to
homogeneous capability tiers and lists the Pi model IDs allowed in each tier.
The selector chooses only among models in the assigned tier. Provider failures
fall back through that tier's candidates; model choices and failures are saved
with the run.
Invalid, failed, aborted, and timed-out responses fail the node. Role tool
declarations restrict the child's built-in tools; absent declarations use the
built-in coding tools. Delegates disable MCP and recursive harness tools, append
to Pi's system prompt, and retain permission gates. Unknown tools and protected
operations require confirmation and are blocked in non-interactive delegates.
These gates are not an OS sandbox; third-party extension internals and shell
programs remain trusted code.

Interactive sessions default to `accept-edits` (or the last mode saved via
`/permissions [auto|accept-edits|scoped|confirm-changes|confirm-all]`, stored in
`~/.pi/agent/harness-permissions.json`). `auto` allows tool calls, indirect
shells, and dev commands without prompting (guarding only system privilege
escalation and sensitive credentials); `accept-edits` allows reads, workspace
edits, and local shell commands including expansions/subshells while asking for
risky, external, or out-of-scope operations.

Non-interactive delegates default to the `scoped` permission policy, which allows local shell commands joined by
`;`, `&&`, `||`, newlines, and pipes, including `2>&1` and file redirections
inside the allowed roots. Each command, redirection, and `cd` target is checked
against the session's current directory and `/add-dir` roots. Directory changes
do not add new trusted roots. Credentials, paths outside those roots, protected
Git/package operations, and unsupported shell syntax still require confirmation.
Trusted Pi resource directories permit reads only. Use `/reload` to load updated
extension code in a running Pi session.

#### Workflow graphs and resume

Graphs pass structured predecessor results to dependent nodes. Existing DAGs
retain bounded concurrency and a single shared-checkout writer. Routed graphs
run one selected path at a time, use declared outcome conditions first, and
allow only acyclic route edges; iterative edit/review work uses a bounded
`review_loop` node (at most three passes). State is saved at pending, running,
progress, completion, and failure transitions with atomic state-file
replacement. Use `graph_status({runId})` to inspect a saved run and
`graph_resume({runId})` to continue it; completed nodes are retained and
interrupted nodes rerun only when the saved graph and model-tier configuration
hashes still match. Delegate transcripts are bounded to 64 KiB, JSONL records
to 1 MiB; timeout or cancellation terminates the process group and escalates to
kill.

#### Resource discovery and reload

Skills and prompts use Pi's conventional discovery directories. The settings and
harness configuration are linked into the user configuration, so Pi may write
runtime changelog state back into this repository through the settings link.

## Verification

### Task contracts and approval flow

Every `graph_run` requires a JSON `contract` string validated against both the
installed skills repository's `schemas/task-contract.schema.json` and this
harness's `schemas/task-execution.schema.json`. For example:

```json
{
  "goal": "Fix the parser regression",
  "repository": "/absolute/path/to/repository",
  "baseSha": "REPLACE_WITH_FULL_GIT_HEAD_SHA",
  "acceptanceCriteria": ["The regression test passes"],
  "writeAllowed": ["src/**", "tests/**"],
  "writeForbidden": ["AGENTS.md", ".github/**"],
  "approvalGates": { "scope": true, "completion": true }
}
```

The repository must be the Git root and `baseSha` its current HEAD. Criteria
must exactly match the graph. Optional write rules accept exact paths,
`directory/**`, or `**`; an empty `writeAllowed` permits no source changes.
Omitting write rules leaves file scope unrestricted within the approved goal.
Scope checks detect changes after execution; they do not sandbox shell commands.

Use `graph_plan` to create a goal graph, then inspect its criteria and supply
the matching contract to `graph_run({name, contract})`. For shared templates,
use `graph_create({graph: "feature", acceptanceCriteria: [...]})` first.
Templates resolve alongside the installed roles directory, so a separate
`~/.agents/workflows` link is unnecessary. Pi adapts portable templates into
sequential routes in dependency order; a review must accept before continuing.
Templates without a verifier stop for human input and cannot complete a goal.

The interactive host asks for scope approval before execution and completion
approval after verifier evidence covers all criteria. Decisions, local operator
identity, timestamps, contract and graph hashes, and source fingerprints are
persisted in the run record. Noninteractive runs stop with `needs_user`.
Declined completion can be revisited with `graph_resume({runId})` without
rerunning the verifier. `graph_status` exposes phase and approval history.
Only the tool's final `status=complete` authorizes goal completion.

### Checkpoints and resumability

Checkpoints fingerprint HEAD, index entries, tracked files, nonignored untracked
files, executable modes, and symlink targets. Evidence records receive the
source fingerprint and contract hash from the harness. Verifiers must leave
source unchanged. Governed runs serialize nodes and lock the checkout and run
to avoid overlapping executions. Resume refuses source/configuration/contract
drift; interrupted work additionally requires human approval before replay.
Legacy runs without contracts require a new run. After a crash, lock directories
must be removed manually only after confirming no runner is active.

### Limits and trust boundaries

These checkpoints identify source state; they do not store file contents or
restore a lost checkout. Ignored build artifacts and external dependencies are
outside the fingerprint, and submodule checkouts are currently rejected. Agent
evidence remains a claim bound to source, rather than an independently verified
test attestation. Approval records use local filesystem trust and the local
operator name, not an authenticated remote identity. Independent acceptance,
credential isolation, and trusted publication remain future unattended-run work.

### Local validation

From this repository root, validate the installed Pi packages and resource
loading:

```bash
npm --prefix pi run check:setup
```

Run static checks, the regression suite, package manifest validation, and
installed user-level resource loading with:

```bash
npm --prefix pi run check
npm --prefix pi test
./pi/install.sh --check
npm --prefix pi run check:setup
```

### Runtime checks

Check the installed CLI version, configured model availability, declared
packages, and native MCP connections separately:

```bash
pi --version
pi --list-models gpt-6.1-sol
pi list
pi mcp list
```

Expect CLI version `1.5.2`, the configured model in the catalog, the exact
packages in `packages.lock.json`, and any machine-configured MCP servers (an
empty server list is valid). `check:setup` requires the configured packages to be installed at their
pinned versions. It fails on resource-loading errors, warnings, or built-in
command conflicts; it does not run session-start hooks or make a model request.
Start `pi` for interactive skill, delegation, graph, and permission smoke tests.
