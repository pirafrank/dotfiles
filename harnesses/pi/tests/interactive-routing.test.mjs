import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { routeInteractive } from "../lib/interactive-routing.mjs";
import { readRoutingStats } from "../lib/routing-log.mjs";
import { validateModelConfig } from "../lib/model-selection.mjs";
import { createJiti } from "jiti";

function fixture(answers = []) {
  const models = ["fast", "medium", "frontier", "selector", "backup"].map(id => ({ provider: "test", id, reasoning: true }));
  const config = {
    selectorModel: "test/selector",
    reviewPasses: 1,
    routing: {
      confidenceThreshold: 0.75,
      fallbackTier: "medium",
      hardEscalateCategories: ["security", "multi_file_refactor", "architecture"],
    },
    roles: { explorer: "fast" },
    tiers: Object.fromEntries(["fast", "medium", "frontier"].map(id => [id, { class: id, models: [`test/${id}`] }]))
  };
  let calls = 0;
  const registry = {
    getAll: () => models,
    getAvailable: () => models,
    complete: async () => {
      calls++;
      const answer = answers.shift();
      if (answer instanceof Error) throw answer;
      if (answer && typeof answer === "object") {
        return { content: [{ type: "text", text: JSON.stringify(answer) }] };
      }
      return { content: [{ type: "text", text: JSON.stringify({ tier: answer, category: "explanation", confidence: 0.9, reason: "test" }) }] };
    }
  };
  return { config, registry, models, calls: () => calls };
}
const request = { reason: "user", messages: [{ role: "user", content: "Help with this task" }] };

for (const [tier, expectedThinking] of [["fast", "low"], ["medium", "medium"], ["frontier", "high"]]) test(`routes a prompt to ${tier}`, async () => {
  const f = fixture([tier]);
  const routed = await routeInteractive(f.config, f.registry, request, { log: false });
  assert.equal(routed.model.id, tier);
  assert.equal(routed.thinkingLevel, expectedThinking);
});
test("respects explicit thinkingLevel override and clamps to model support", async () => {
  const f = fixture(["fast", "frontier", "medium"]);
  // Model with xhigh support honors xhigh override
  f.models[0].thinkingLevelMap = { low: "low", medium: "medium", high: "high", xhigh: "xhigh", max: null };
  assert.equal(
    (await routeInteractive(f.config, f.registry, { ...request, thinkingLevel: "xhigh" }, { log: false })).thinkingLevel,
    "xhigh",
  );
  // Model without xhigh clamps xhigh down to high
  assert.equal(
    (await routeInteractive(f.config, f.registry, { ...request, thinkingLevel: "xhigh" }, { log: false })).thinkingLevel,
    "high",
  );
  // Non-reasoning model always gets off
  f.models[1].reasoning = false;
  assert.equal(
    (await routeInteractive(f.config, f.registry, { ...request, thinkingLevel: "high" }, { log: false })).thinkingLevel,
    "off",
  );
});
test("steps low-confidence fast to medium and low-confidence medium to frontier", async () => {
  const f = fixture([
    { tier: "fast", category: "explanation", confidence: 0.5, reason: "ambiguous" },
    { tier: "medium", category: "explanation", confidence: 0.5, reason: "still ambiguous" },
  ]);
  const first = await routeInteractive(f.config, f.registry, request, { log: false });
  assert.equal(first.model.id, "medium");
  assert.equal(first.thinkingLevel, "medium");
  const second = await routeInteractive(f.config, f.registry, request, { log: false });
  assert.equal(second.model.id, "frontier");
  assert.equal(second.thinkingLevel, "high");
});
test("keeps debugging at medium instead of hard-escalating to frontier", async () => {
  const f = fixture([{ tier: "medium", category: "debugging", confidence: 0.9, reason: "single error" }]);
  const routed = await routeInteractive(f.config, f.registry, request, { log: false });
  assert.equal(routed.model.id, "medium");
  assert.equal(routed.thinkingLevel, "medium");
});
test("escalates to frontier for hard-escalate categories", async () => {
  const f = fixture([{ tier: "medium", category: "security", confidence: 0.99, reason: "auth review" }]);
  assert.equal((await routeInteractive(f.config, f.registry, request, { log: false })).model.id, "frontier");
});
for (const answer of [new Error("offline"), "invented-tier"]) test(`medium fallback on ${answer}`, async () => {
  const f = fixture([answer]);
  assert.equal((await routeInteractive(f.config, f.registry, request, { log: false })).model.id, "medium");
});
test("failed physical selection chooses first available candidate", async () => {
  const f = fixture(["medium", new Error("timeout")]);
  f.config.tiers.medium.models.push("test/backup");
  assert.equal((await routeInteractive(f.config, f.registry, request, { log: false })).model.id, "medium");
});
test("unavailable medium fails clearly when classification fails", async () => {
  const f = fixture([new Error("offline")]);
  f.models.splice(1, 1);
  await assert.rejects(routeInteractive(f.config, f.registry, request, { log: false }), /no available models in tier medium/);
});
for (const reason of ["continuation", "retry", "direct"]) test(`${reason} preserves physical dispatch without classification`, async () => {
  const f = fixture();
  const previous = { model: f.models[2], thinkingLevel: "high" };
  assert.deepEqual(await routeInteractive(f.config, f.registry, { ...request, reason, previous }, { log: false }), previous);
  assert.equal(f.calls(), 0);
});
test("cancellation propagates", async () => {
  const f = fixture();
  await assert.rejects(routeInteractive(f.config, f.registry, { ...request, signal: AbortSignal.abort() }, { log: false }), { name: "AbortError" });
});
test("logs routing telemetry and summarizes stats", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pi-routing-log-"));
  const logFile = join(dir, "routing_log.jsonl");
  try {
    const f = fixture([
      { tier: "fast", category: "boilerplate", confidence: 0.95, reason: "simple helper" },
      { tier: "medium", category: "security", confidence: 0.92, reason: "token validation" },
      new Error("selector down"),
    ]);
    await routeInteractive(f.config, f.registry, request, { logFile });
    await routeInteractive(f.config, f.registry, request, { logFile });
    await routeInteractive(f.config, f.registry, request, { logFile });
    const stats = await readRoutingStats(logFile);
    assert.equal(stats.total, 3);
    assert.equal(stats.escalated, 1);
    assert.equal(stats.fallbacks, 1);
    assert.equal(stats.byTier.fast, 1);
    assert.equal(stats.byTier.frontier, 1);
    assert.equal(stats.byTier.medium, 1);
    assert.equal(stats.byCategory.security, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("validateModelConfig rejects invalid routing policy and accepts committed harness.json", async () => {
  const f = fixture();
  assert.throws(() => validateModelConfig({ ...f.config, routing: { confidenceThreshold: 2 } }, f.registry), /confidenceThreshold/);
  assert.throws(() => validateModelConfig({ ...f.config, routing: { fallbackTier: "missing" } }, f.registry), /fallbackTier/);
  const harness = JSON.parse(await readFile(new URL("../harness.json", import.meta.url), "utf8"));
  const settings = JSON.parse(await readFile(new URL("../settings.json", import.meta.url), "utf8"));
  const enabled = new Set(settings.enabledModels);
  const allRefs = new Set([harness.selectorModel, ...Object.values(harness.tiers).flatMap((t) => t.models)]);
  for (const ref of allRefs) {
    assert.ok(enabled.has(ref), `harness.json model not in settings.json enabledModels: ${ref}`);
    assert.ok(/^(litellm|cheaper-inference|opencode)\//.test(ref), `unexpected provider in harness.json: ${ref}`);
  }
  const catalog = [...allRefs].map((ref) => {
    const slash = ref.indexOf("/");
    return { provider: ref.slice(0, slash), id: ref.slice(slash + 1) };
  });
  assert.doesNotThrow(() => validateModelConfig(harness, { getAll: () => catalog }));
});
test("extension registers harness/auto and /routing-stats without session_start auto-switch", async () => {
  const register = (await createJiti(import.meta.url).import("../extensions/interactive-router/index.ts")).default;
  let definition;
  const hooks = [];
  const commands = new Map();
  register({
    registerVirtualModel: value => definition = value,
    registerCommand: (name, value) => commands.set(name, value),
    on: (event) => hooks.push(event),
    setModel: async () => assert.fail("should never auto-switch models on session_start")
  });
  assert.equal(definition.provider + "/" + definition.id, "harness/auto");
  assert.deepEqual(definition.thinkingLevels, ["off", "low", "medium", "high", "xhigh"]);
  assert.equal(hooks.includes("session_start"), false);
  assert.ok(commands.has("routing-stats"));
});
