import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

const DAY_MS = 24 * 60 * 60 * 1000;
const TOOLS_SUMMARIES_KEY = "Tools/summaries";
const DEFAULT_MAX_MODELS = 20;

export function resolveSessionsDir(env = process.env, getHomeDir = homedir) {
  const configured = typeof env?.PI_CODING_AGENT_SESSION_DIR === "string"
    ? env.PI_CODING_AGENT_SESSION_DIR.trim()
    : "";
  return configured || path.join(getHomeDir(), ".pi", "agent", "sessions");
}

function startOfLocalDayMs(nowMs) {
  const date = new Date(nowMs);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export const COST_SUBCOMMANDS = [
  { value: "all", label: "all", description: "All-time spend by provider and model" },
  { value: "today", label: "today", description: "Spend since local midnight" },
  { value: "week", label: "week", description: "Spend over the last 7 days" },
  { value: "month", label: "month", description: "Spend over the last 30 days" },
  { value: "session", label: "session", description: "Current session breakdown" },
  { value: "provider", label: "provider", description: "Pick a provider with fuzzy search" },
  { value: "help", label: "help", description: "Show /cost usage help" },
];

export function parseCostArgs(rawArgs = "", nowMs = Date.now()) {
  const tokens = String(rawArgs || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  let scope = "all";
  let sinceMs = null;
  let provider = null;
  let pickProvider = false;
  let timeLabel = "all time";
  const explicit = tokens.length > 0;

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const lower = token.toLowerCase();

    if (lower === "help" || lower === "--help" || lower === "-h") {
      return { scope: "help", sinceMs: null, provider: null, pickProvider: false, explicit: true, label: "help" };
    }
    if (lower === "session") {
      scope = "session";
      continue;
    }
    if (lower === "all") {
      scope = "all";
      sinceMs = null;
      timeLabel = "all time";
      continue;
    }
    if (lower === "today") {
      sinceMs = startOfLocalDayMs(nowMs);
      timeLabel = "today";
      continue;
    }
    if (lower === "week") {
      sinceMs = nowMs - 7 * DAY_MS;
      timeLabel = "last 7 days";
      continue;
    }
    if (lower === "month") {
      sinceMs = nowMs - 30 * DAY_MS;
      timeLabel = "last 30 days";
      continue;
    }
    if (lower === "provider" || lower === "providers") {
      pickProvider = true;
      continue;
    }
    if (lower === "days" || lower.startsWith("days=")) {
      const value = lower === "days" ? tokens[i + 1] : token.slice("days=".length);
      if (lower === "days") i += 1;
      const days = Number(value);
      if (!Number.isFinite(days) || days <= 0) {
        return {
          scope: "error",
          error: `Invalid days value: ${value ?? "(missing)"}. Expected a positive number.`,
          sinceMs: null,
          provider: null,
          pickProvider: false,
          explicit: true,
          label: "error",
        };
      }
      sinceMs = nowMs - days * DAY_MS;
      timeLabel = `last ${days} day${days === 1 ? "" : "s"}`;
      continue;
    }
    if (token.startsWith("-")) {
      return {
        scope: "error",
        error: `Unknown option: ${token}. Run /cost help for usage.`,
        sinceMs: null,
        provider: null,
        pickProvider: false,
        explicit: true,
        label: "error",
      };
    }

    if (provider !== null) {
      return {
        scope: "error",
        error: `Unexpected extra argument: ${token}. Run /cost help for usage.`,
        sinceMs: null,
        provider: null,
        pickProvider: false,
        explicit: true,
        label: "error",
      };
    }
    provider = token;
    pickProvider = false;
  }

  const parts = [];
  if (scope === "session") parts.push("current session");
  if (scope !== "session" || sinceMs !== null) parts.push(timeLabel);
  if (provider) parts.push(`provider: ${provider}`);

  return {
    scope,
    sinceMs,
    provider,
    pickProvider,
    explicit,
    label: parts.join(", "),
  };
}

function parseTimestampMs(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function usageTokens(usage) {
  return (
    (Number(usage.input) || 0) +
    (Number(usage.output) || 0) +
    (Number(usage.cacheRead) || 0) +
    (Number(usage.cacheWrite) || 0)
  );
}

function usageCost(usage) {
  return Number(usage?.cost?.total) || 0;
}

export function extractEntryUsage(entry) {
  if (!entry || typeof entry !== "object") return null;

  let provider;
  let key;
  let usage;

  if (entry.type === "message" && entry.message?.role === "assistant") {
    provider = entry.message.provider || "unknown";
    const model = entry.message.responseModel ?? entry.message.model ?? "unknown";
    key = `${provider}/${model}`;
    usage = entry.message.usage;
  } else if (entry.type === "usage") {
    provider = entry.provider || "unknown";
    const model = entry.model || "unknown";
    key = `${provider}/${model}`;
    usage = entry.usage;
  } else if (entry.type === "message" && entry.message?.role === "toolResult" && entry.message.usage) {
    provider = TOOLS_SUMMARIES_KEY;
    key = TOOLS_SUMMARIES_KEY;
    usage = entry.message.usage;
  } else if ((entry.type === "branch_summary" || entry.type === "compaction") && entry.usage) {
    provider = TOOLS_SUMMARIES_KEY;
    key = TOOLS_SUMMARIES_KEY;
    usage = entry.usage;
  }

  if (!key || !usage || typeof usage !== "object") return null;

  const cost = usageCost(usage);
  const tokens = usageTokens(usage);
  if (cost <= 0 && tokens <= 0) return null;

  const timestampMs = parseTimestampMs(entry.timestamp ?? entry.message?.timestamp);
  return { provider, key, cost, tokens, timestampMs };
}

function createAccumulator() {
  return {
    totalCost: 0,
    totalTokens: 0,
    matchedEntries: 0,
    byProvider: new Map(),
    byModel: new Map(),
  };
}

function addToAccumulator(acc, item) {
  acc.totalCost += item.cost;
  acc.totalTokens += item.tokens;
  acc.matchedEntries += 1;

  const prov = acc.byProvider.get(item.provider) ?? { key: item.provider, cost: 0, tokens: 0 };
  prov.cost += item.cost;
  prov.tokens += item.tokens;
  acc.byProvider.set(item.provider, prov);

  const model = acc.byModel.get(item.key) ?? {
    key: item.key,
    provider: item.provider,
    cost: 0,
    tokens: 0,
  };
  model.cost += item.cost;
  model.tokens += item.tokens;
  acc.byModel.set(item.key, model);
}

function sortEntries(map) {
  return Array.from(map.values()).sort((a, b) => b.cost - a.cost || b.tokens - a.tokens || a.key.localeCompare(b.key));
}

function matchesFilters(item, options) {
  if (options.sinceMs !== null && options.sinceMs !== undefined) {
    if (item.timestampMs === null || item.timestampMs < options.sinceMs) return false;
  }
  if (options.provider) {
    if (item.provider.toLowerCase() !== options.provider.toLowerCase()) return false;
  }
  return true;
}

function finalizeAccumulator(acc, extra = {}) {
  return {
    totalCost: acc.totalCost,
    totalTokens: acc.totalTokens,
    matchedEntries: acc.matchedEntries,
    byProvider: sortEntries(acc.byProvider),
    byModel: sortEntries(acc.byModel),
    ...extra,
  };
}

export function aggregateEntries(entries, options = {}) {
  const acc = createAccumulator();
  for (const entry of entries) {
    const item = extractEntryUsage(entry);
    if (!item || !matchesFilters(item, options)) continue;
    addToAccumulator(acc, item);
  }
  return finalizeAccumulator(acc, { fileCount: null, sessionsDir: null });
}

async function listJsonlFiles(dir) {
  const files = [];
  let dirents;
  try {
    dirents = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error && (error.code === "ENOENT" || error.code === "ENOTDIR")) return files;
    throw error;
  }

  for (const dirent of dirents) {
    const fullPath = path.join(dir, dirent.name);
    if (dirent.isDirectory()) {
      const nested = await listJsonlFiles(fullPath);
      for (const file of nested) files.push(file);
    } else if (dirent.isFile() && dirent.name.endsWith(".jsonl")) {
      files.push(fullPath);
    }
  }
  return files;
}

export async function aggregateSessionsDir(sessionsDir, options = {}) {
  const files = await listJsonlFiles(sessionsDir);
  const acc = createAccumulator();
  let skippedLines = 0;

  for (const file of files) {
    let text;
    try {
      text = await readFile(file, "utf8");
    } catch {
      continue;
    }

    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        skippedLines += 1;
        continue;
      }
      const item = extractEntryUsage(entry);
      if (!item || !matchesFilters(item, options)) continue;
      addToAccumulator(acc, item);
    }
  }

  return finalizeAccumulator(acc, {
    fileCount: files.length,
    sessionsDir,
    skippedLines,
  });
}

export function formatTokensCompact(tokens) {
  const value = Math.round(Number(tokens) || 0);
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(value);
}

export function formatUsd(cost) {
  const value = Number(cost) || 0;
  if (value === 0) return "$0.000";
  if (value < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(3)}`;
}

export function formatProviderSummary(item) {
  const noCost = item.cost === 0 && item.tokens > 0 ? " [no cost]" : "";
  return `${formatUsd(item.cost)} (${formatTokensCompact(item.tokens)} tok)${noCost}`;
}

function formatRow(key, cost, tokens, maxKeyWidth) {
  const noCost = cost === 0 && tokens > 0 ? " [no cost]" : "";
  return `  ${key.padEnd(maxKeyWidth)}  ${formatUsd(cost).padStart(9)}  (${formatTokensCompact(tokens)} tok)${noCost}`;
}

export function formatCostUsageHelp() {
  return [
    "Usage: /cost [all|today|week|month|session|provider] [days <n>] [provider]",
    "Examples:",
    "  /cost                 Interactive fuzzy picker (or all-time when non-interactive)",
    "  /cost all             All-time spend by provider and model",
    "  /cost today           Spend since local midnight",
    "  /cost week            Spend over the last 7 days",
    "  /cost month           Spend over the last 30 days",
    "  /cost days 14         Spend over the last 14 days",
    "  /cost session         Current session breakdown",
    "  /cost provider        Interactive fuzzy provider picker (all time)",
    "  /cost week provider   Interactive fuzzy provider picker (last 7 days)",
    "  /cost opencode        All-time spend for one provider",
    "  /cost week opencode   Last 7 days for one provider",
  ].join("\n");
}

export function formatCostReport(stats, options = {}) {
  const label = options.label || "all time";
  const maxModels = options.maxModels ?? (options.provider ? Infinity : DEFAULT_MAX_MODELS);
  const lines = [];

  const sessionMeta = stats.fileCount !== null && stats.fileCount !== undefined
    ? ` across ${stats.fileCount} session file${stats.fileCount === 1 ? "" : "s"}`
    : "";
  lines.push(`Cost (${label})${sessionMeta}`);
  lines.push(`Total: ${formatUsd(stats.totalCost)} (${formatTokensCompact(stats.totalTokens)} tok)`);

  if (stats.matchedEntries === 0) {
    lines.push("No matching usage entries found.");
    return lines.join("\n");
  }

  if (!options.provider && stats.byProvider.length > 0) {
    const providerWidth = Math.max(...stats.byProvider.map((item) => item.key.length));
    lines.push("");
    lines.push("By provider:");
    for (const item of stats.byProvider) {
      lines.push(formatRow(item.key, item.cost, item.tokens, providerWidth));
    }
  }

  if (stats.byModel.length > 0) {
    const visibleModels = stats.byModel.slice(0, maxModels);
    const modelWidth = Math.max(...visibleModels.map((item) => item.key.length));
    lines.push("");
    lines.push("By model:");
    for (const item of visibleModels) {
      lines.push(formatRow(item.key, item.cost, item.tokens, modelWidth));
    }
    const hidden = stats.byModel.length - visibleModels.length;
    if (hidden > 0) {
      lines.push(`  ... and ${hidden} more model${hidden === 1 ? "" : "s"}`);
    }
  }

  return lines.join("\n");
}
