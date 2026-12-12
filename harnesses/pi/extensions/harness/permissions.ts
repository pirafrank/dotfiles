import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { classifyToolCall } from "../../lib/permissions.mjs";

function addedDirectories(ctx: any): string[] {
  let dirs: unknown[] = [];
  for (const entry of ctx.sessionManager.getBranch()) {
    if (entry.type === "custom" && entry.customType === "add-dir:state") {
      dirs = (entry.data as { dirs?: unknown[] })?.dirs ?? [];
    }
  }
  return dirs.flatMap((dir: any) => typeof dir?.absolutePath === "string" ? [dir.absolutePath] : []);
}

function trustedReadDirectories(): string[] {
  const home = homedir();
  return [
    resolve(home, ".pi"),
    resolve(home, ".local/share/skills"),
    resolve(home, ".agents/skills"),
    resolve(home, ".codex/skills"),
    resolve(home, "dotfiles/harnesses/pi"),
  ];
}

const policies = [
  { id: "auto", label: "Auto mode (agy/codex/claude-style)", description: "Allow tool calls and shell commands without prompting, except system privilege escalation and sensitive credentials." },
  { id: "accept-edits", label: "Accept edits & local shell", description: "Allow reads, workspace edits, and local shell commands (including expansions/subshells); ask for risky, external, or out-of-scope operations." },
  { id: "scoped", label: "Scoped access (current + /add-dir roots)", description: "Allow local commands, chains, and pipelines inside the listed roots; ask outside them or for risky/ambiguous operations." },
  { id: "confirm-changes", label: "Confirm shell commands and edits", description: "Ask before every shell command or file change. Reads still follow the scoped policy." },
  { id: "confirm-all", label: "Confirm every tool call", description: "Ask before every tool call, including reads and orchestration." },
];

const defaultPolicyFile = () => join(getAgentDir(), "harness-permissions.json");

function readDefaultPolicy(): string {
  try {
    const raw = readFileSync(defaultPolicyFile(), "utf8");
    const id = JSON.parse(raw)?.policy;
    if (typeof id === "string" && policies.some((policy) => policy.id === id)) return id;
  } catch {
    // Fall back when no user-level preference has been saved yet.
  }
  return "accept-edits";
}

function saveDefaultPolicy(policy: string): void {
  try {
    const file = defaultPolicyFile();
    mkdirSync(resolve(file, ".."), { recursive: true });
    writeFileSync(file, JSON.stringify({ policy }, null, 2) + "\n", "utf8");
  } catch {
    // Non-fatal: session entry still records the policy.
  }
}

function currentPolicy(ctx: any): string {
  let selected: string | undefined;
  for (const entry of ctx.sessionManager.getBranch()) {
    if (entry.type === "custom" && entry.customType === "harness:permissions") {
      const id = (entry.data as { policy?: string })?.policy;
      if (id && policies.some((policy) => policy.id === id)) selected = id;
    }
  }
  if (selected) return selected;
  return ctx.hasUI ? readDefaultPolicy() : "scoped";
}

function applyPolicyStatus(ctx: any, policy: string): void {
  if (ctx.hasUI && typeof ctx.ui?.setStatus === "function") {
    ctx.ui.setStatus("harness-permissions", `perm: ${policy}`);
  }
}

export function registerPermissions(pi: ExtensionAPI) {
  pi.on("session_start", async (_event: any, ctx: any) => {
    applyPolicyStatus(ctx, currentPolicy(ctx));
  });

  pi.registerCommand("permissions", {
    description: "Choose the permission policy for this Pi session and default interactive sessions",
    handler: async (args, ctx: any) => {
      if (!ctx.hasUI) {
        ctx.ui.notify("/permissions requires an interactive UI", "warning");
        return;
      }
      const dirs = addedDirectories(ctx);
      const current = currentPolicy(ctx);
      const arg = typeof args === "string" ? args.trim() : "";
      let policy = arg ? policies.find((candidate) => candidate.id === arg) : undefined;
      if (arg && !policy) {
        ctx.ui.notify(`Unknown permission policy "${arg}". Available: ${policies.map((p) => p.id).join(", ")}`, "warning");
        return;
      }
      if (!policy) {
        const choices = policies.map((candidate) => `${candidate.id === current ? "✓ " : "  "}${candidate.label} — ${candidate.description}`);
        const selected = await ctx.ui.select(`Permission policy (current: ${current})`, choices);
        if (!selected) return;
        const index = choices.indexOf(selected);
        policy = policies[index];
      }
      if (!policy) return;
      pi.appendEntry("harness:permissions", { policy: policy.id });
      saveDefaultPolicy(policy.id);
      applyPolicyStatus(ctx, policy.id);
      ctx.ui.notify([
        `Permission policy set to: ${policy.label}`,
        `Current directory: ${ctx.cwd}`,
        ...(dirs.length ? dirs.map((dir) => `Added directory: ${dir}`) : ["No directories added with /add-dir"]),
        `Trusted read directories: ${trustedReadDirectories().join(", ")}`,
        "Saved to this Pi session and as your default for future interactive sessions.",
      ].join("\n"), "info");
    },
  });

  pi.on("tool_call", async (event: any, ctx: any) => {
    const policy = currentPolicy(ctx);
    if (policy === "confirm-all" || (policy === "confirm-changes" && ["bash", "powershell", "shell", "exec", "exec_command", "write", "edit"].includes(event.toolName))) {
      if (!ctx.hasUI) return { block: true, reason: `Blocked in non-interactive mode by session policy: ${policy}` };
      const accepted = await ctx.ui.confirm("Permission required", `${policy === "confirm-all" ? "Confirm every tool call" : "Confirm shell or file change"}\n${event.toolName}: ${JSON.stringify(event.input).slice(0, 4096)}`);
      if (!accepted) return { block: true, reason: `Blocked by user under session policy: ${policy}` };
      return;
    }
    const verdict = classifyToolCall(event.toolName, {
      ...event.input,
      addedDirs: addedDirectories(ctx),
      readDirs: trustedReadDirectories(),
    }, ctx.cwd, { policy });
    if (verdict.action === "allow") return;
    if (!ctx.hasUI) return { block: true, reason: `Blocked in non-interactive mode: ${verdict.reason}` };
    const accepted = await ctx.ui.confirm("Permission required", `${event.toolName}: ${verdict.reason}\n${JSON.stringify(event.input).slice(0, 4096)}`);
    if (!accepted) return { block: true, reason: `Blocked by user: ${verdict.reason}` };
  });
}
