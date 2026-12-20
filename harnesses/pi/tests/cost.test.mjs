import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  aggregateEntries,
  aggregateSessionsDir,
  extractEntryUsage,
  formatCostReport,
  parseCostArgs,
  resolveSessionsDir,
} from "../lib/cost.mjs";

test("resolveSessionsDir prefers PI_CODING_AGENT_SESSION_DIR", () => {
  assert.equal(
    resolveSessionsDir({ PI_CODING_AGENT_SESSION_DIR: "/custom/sessions" }, () => "/home/user"),
    "/custom/sessions",
  );
  assert.equal(
    resolveSessionsDir({}, () => "/home/user"),
    path.join("/home/user", ".pi", "agent", "sessions"),
  );
});

test("parseCostArgs handles scopes, time filters, providers, and errors", () => {
  const now = Date.UTC(2026, 11, 20, 12, 0, 0);

  assert.deepEqual(parseCostArgs("", now), {
    scope: "all",
    sinceMs: null,
    provider: null,
    pickProvider: false,
    explicit: false,
    label: "all time",
  });

  const week = parseCostArgs("week opencode", now);
  assert.equal(week.scope, "all");
  assert.equal(week.provider, "opencode");
  assert.equal(week.pickProvider, false);
  assert.equal(week.explicit, true);
  assert.equal(week.sinceMs, now - 7 * 24 * 60 * 60 * 1000);
  assert.equal(week.label, "last 7 days, provider: opencode");

  const weekPick = parseCostArgs("week provider", now);
  assert.equal(weekPick.scope, "all");
  assert.equal(weekPick.provider, null);
  assert.equal(weekPick.pickProvider, true);
  assert.equal(weekPick.label, "last 7 days");

  const providerExplicit = parseCostArgs("provider opencode", now);
  assert.equal(providerExplicit.provider, "opencode");
  assert.equal(providerExplicit.pickProvider, false);
  assert.equal(providerExplicit.label, "all time, provider: opencode");

  const sessionPick = parseCostArgs("session provider", now);
  assert.equal(sessionPick.scope, "session");
  assert.equal(sessionPick.pickProvider, true);
  assert.equal(sessionPick.label, "current session");

  const days = parseCostArgs("days 3", now);
  assert.equal(days.sinceMs, now - 3 * 24 * 60 * 60 * 1000);
  assert.equal(days.label, "last 3 days");

  assert.equal(parseCostArgs("session", now).scope, "session");
  assert.equal(parseCostArgs("--help", now).scope, "help");
  assert.equal(parseCostArgs("days abc", now).scope, "error");
  assert.equal(parseCostArgs("--unknown", now).scope, "error");
  assert.equal(parseCostArgs("foo bar", now).scope, "error");
});

test("extractEntryUsage handles all canonical Pi usage entry types", () => {
  const assistant = extractEntryUsage({
    type: "message",
    timestamp: "2026-12-20T10:00:00.000Z",
    message: {
      role: "assistant",
      provider: "opencode",
      model: "auto",
      responseModel: "glm-5.3",
      usage: { input: 100, output: 50, cacheRead: 20, cacheWrite: 10, cost: { total: 0.05 } },
    },
  });
  assert.equal(assistant.provider, "opencode");
  assert.equal(assistant.key, "opencode/glm-5.3");
  assert.equal(assistant.cost, 0.05);
  assert.equal(assistant.tokens, 180);

  const usageEntry = extractEntryUsage({
    type: "usage",
    timestamp: "2026-12-20T10:01:00.000Z",
    provider: "anthropic",
    model: "claude-sonnet",
    usage: { input: 0, output: 0, cacheRead: 1000, cacheWrite: 0, cost: { total: 0.01 } },
  });
  assert.equal(usageEntry.key, "anthropic/claude-sonnet");
  assert.equal(usageEntry.tokens, 1000);

  const toolResult = extractEntryUsage({
    type: "message",
    timestamp: "2026-12-20T10:02:00.000Z",
    message: {
      role: "toolResult",
      usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cost: { total: 0.002 } },
    },
  });
  assert.equal(toolResult.provider, "Tools/summaries");

  const compaction = extractEntryUsage({
    type: "compaction",
    timestamp: "2026-12-20T10:03:00.000Z",
    usage: { input: 200, output: 100, cacheRead: 0, cacheWrite: 0, cost: { total: 0.004 } },
  });
  assert.equal(compaction.key, "Tools/summaries");

  assert.equal(extractEntryUsage({ type: "message", message: { role: "user" } }), null);
});

test("aggregateEntries sums totals and respects provider/time filters", () => {
  const entries = [
    {
      type: "message",
      timestamp: "2026-12-10T10:00:00.000Z",
      message: {
        role: "assistant",
        provider: "openai-codex",
        model: "gpt-6-luna",
        usage: { input: 500, output: 100, cacheRead: 0, cacheWrite: 0, cost: { total: 0.12 } },
      },
    },
    {
      type: "message",
      timestamp: "2026-12-20T10:00:00.000Z",
      message: {
        role: "assistant",
        provider: "subq",
        model: "subq-savant-1.4",
        usage: { input: 400, output: 200, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } },
      },
    },
    {
      type: "message",
      timestamp: "2026-12-20T11:00:00.000Z",
      message: {
        role: "assistant",
        provider: "openai-codex",
        model: "gpt-6-sol",
        usage: { input: 1000, output: 500, cacheRead: 0, cacheWrite: 0, cost: { total: 0.25 } },
      },
    },
  ];

  const all = aggregateEntries(entries);
  assert.ok(Math.abs(all.totalCost - 0.37) < 1e-9);
  assert.equal(all.totalTokens, 2700);
  assert.equal(all.byProvider[0].key, "openai-codex");
  assert.equal(all.byProvider[1].key, "subq");

  const report = formatCostReport(all, { label: "all time" });
  assert.match(report, /By provider:/);
  assert.match(report, /By model:/);
  assert.match(report, /\[no cost\]/);

  const filtered = aggregateEntries(entries, {
    sinceMs: Date.parse("2026-12-19T00:00:00.000Z"),
    provider: "openai-codex",
  });
  assert.ok(Math.abs(filtered.totalCost - 0.25) < 1e-9);
  assert.equal(filtered.byModel.length, 1);
  assert.equal(filtered.byModel[0].key, "openai-codex/gpt-6-sol");
});

test("aggregateSessionsDir walks nested dirs and skips malformed lines", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "pi-cost-test-"));
  try {
    const nested = path.join(dir, "--proj--");
    await mkdir(nested, { recursive: true });
    await writeFile(
      path.join(nested, "s1.jsonl"),
      [
        JSON.stringify({
          type: "message",
          timestamp: "2026-12-20T10:00:00.000Z",
          message: {
            role: "assistant",
            provider: "litellm",
            model: "claude-sonnet",
            usage: { input: 1000, output: 200, cacheRead: 0, cacheWrite: 0, cost: { total: 0.04 } },
          },
        }),
        "{broken json line",
        "",
        JSON.stringify({
          type: "usage",
          timestamp: "2026-12-20T10:05:00.000Z",
          provider: "litellm",
          model: "claude-sonnet",
          usage: { input: 0, output: 0, cacheRead: 500, cacheWrite: 0, cost: { total: 0.01 } },
        }),
      ].join("\n"),
      "utf8",
    );

    const stats = await aggregateSessionsDir(dir);
    assert.equal(stats.fileCount, 1);
    assert.equal(stats.skippedLines, 1);
    assert.ok(Math.abs(stats.totalCost - 0.05) < 1e-9);
    assert.equal(stats.totalTokens, 1700);
    assert.equal(stats.byModel[0].key, "litellm/claude-sonnet");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("aggregateSessionsDir handles missing directory gracefully", async () => {
  const stats = await aggregateSessionsDir(path.join(tmpdir(), "pi-cost-does-not-exist-987654"));
  assert.equal(stats.fileCount, 0);
  assert.equal(stats.totalCost, 0);
  assert.equal(stats.matchedEntries, 0);
});
