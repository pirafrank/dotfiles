import { readFile } from "node:fs/promises";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { routeInteractive } from "../../lib/interactive-routing.mjs";
import { readRoutingStats } from "../../lib/routing-log.mjs";

const configUrl = new URL("../../harness.json", import.meta.url);

async function loadConfig() {
  return JSON.parse(await readFile(configUrl, "utf8"));
}

function formatMap(counts: Record<string, number>) {
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  return entries.length ? entries.map(([key, count]) => `${key}=${count}`).join(", ") : "none";
}

export default function registerInteractiveRouter(pi: ExtensionAPI) {
  pi.registerVirtualModel({
    provider: "harness",
    id: "auto",
    name: "Harness Auto",
    thinkingLevels: ["medium"],
    async route(request, ctx) {
      const config = await loadConfig();
      return routeInteractive(config, ctx.modelRegistry, request);
    }
  });

  pi.registerCommand("routing-stats", {
    description: "Show summary statistics from the harness routing telemetry log",
    handler: async (_args, ctx) => {
      const config = await loadConfig();
      const stats = await readRoutingStats(config.routing?.logFile);
      const lines = [
        `Routing log: ${stats.path}`,
        `Total decisions: ${stats.total} | Escalated: ${stats.escalated} (${stats.escalationRatePct}%) | Fallbacks: ${stats.fallbacks}`,
        `By tier: ${formatMap(stats.byTier)}`,
        `By category: ${formatMap(stats.byCategory)}`,
        `By model: ${formatMap(stats.byModel)}`,
      ];
      if (stats.topReasons.length) {
        lines.push("Top reasons:");
        for (const item of stats.topReasons) lines.push(`  - (${item.count}) ${item.reason}`);
      }
      ctx.ui.notify(lines.join("\n"), "info");
    }
  });
}
