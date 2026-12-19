import { appendFile, mkdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const DEFAULT_LOG_FILE = join(homedir(), ".pi", "agent", "state", "harness", "routing_log.jsonl");

export function resolveLogPath(logFile) {
  if (!logFile || typeof logFile !== "string") return DEFAULT_LOG_FILE;
  if (logFile.startsWith("~/")) return join(homedir(), logFile.slice(2));
  return logFile;
}

export async function logRoutingDecision(entry, logFile = DEFAULT_LOG_FILE) {
  const path = resolveLogPath(logFile);
  const record = { ts: new Date().toISOString(), ...entry };
  try {
    await mkdir(dirname(path), { recursive: true });
    await appendFile(path, `${JSON.stringify(record)}\n`, "utf8");
  } catch {
    // Telemetry is best-effort and must never break routing.
  }
}

export async function readRoutingStats(logFile = DEFAULT_LOG_FILE) {
  const path = resolveLogPath(logFile);
  let raw = "";
  try {
    raw = await readFile(path, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") {
      return {
        path,
        total: 0,
        escalated: 0,
        escalationRatePct: 0,
        fallbacks: 0,
        byTier: /** @type {Record<string, number>} */ ({}),
        byCategory: /** @type {Record<string, number>} */ ({}),
        byModel: /** @type {Record<string, number>} */ ({}),
        topReasons: /** @type {{ reason: string; count: number }[]} */ ([])
      };
    }
    throw error;
  }

  let total = 0;
  let escalated = 0;
  let fallbacks = 0;
  /** @type {Record<string, number>} */
  const byTier = {};
  /** @type {Record<string, number>} */
  const byCategory = {};
  /** @type {Record<string, number>} */
  const byModel = {};
  const reasonCounts = new Map();

  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    total++;
    if (entry.escalated) escalated++;
    if (entry.fallback) fallbacks++;
    if (entry.tier) byTier[entry.tier] = (byTier[entry.tier] ?? 0) + 1;
    if (entry.category) byCategory[entry.category] = (byCategory[entry.category] ?? 0) + 1;
    if (entry.selectedModel) byModel[entry.selectedModel] = (byModel[entry.selectedModel] ?? 0) + 1;
    if (entry.reason && typeof entry.reason === "string") {
      reasonCounts.set(entry.reason, (reasonCounts.get(entry.reason) ?? 0) + 1);
    }
  }

  const topReasons = [...reasonCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([reason, count]) => ({ reason, count }));

  return {
    path,
    total,
    escalated,
    escalationRatePct: total > 0 ? Math.round((escalated / total) * 1000) / 10 : 0,
    fallbacks,
    byTier,
    byCategory,
    byModel,
    topReasons
  };
}
