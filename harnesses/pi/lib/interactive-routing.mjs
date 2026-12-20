import { clampThinkingLevel } from "@earendil-works/pi-ai";
import { askTriage, chooseTierModel, getTierCandidates } from "./model-selection.mjs";
import { DEFAULT_LOG_FILE, logRoutingDecision } from "./routing-log.mjs";

const DEFAULT_TIER_THINKING_LEVELS = {
  fast: "low",
  medium: "medium",
  frontier: "high",
};

function resolveThinkingLevel(model, tier, requestedLevel) {
  if (!model?.reasoning) return "off";
  const desired = requestedLevel && requestedLevel !== "medium"
    ? requestedLevel
    : (DEFAULT_TIER_THINKING_LEVELS[tier] ?? "medium");
  return clampThinkingLevel(model, desired);
}

const tiers = [
  { id: "fast", description: "Simple questions, lookups, extraction, boilerplate, and small explanations" },
  { id: "medium", description: "Routine coding, edits, single-module debugging, and tool use" },
  { id: "frontier", description: "Complex reasoning, architecture, planning, security, multi-file refactors, and difficult debugging" }
];

const DEFAULT_CATEGORIES = [
  "extraction",
  "boilerplate",
  "explanation",
  "single_file_edit",
  "architecture",
  "multi_file_refactor",
  "debugging",
  "security"
];

const DEFAULT_HARD_ESCALATE = [
  "security",
  "multi_file_refactor",
  "architecture"
];

const DEFAULT_CONFIDENCE_THRESHOLD = 0.75;

function routingOptions(config) {
  const routing = config.routing && typeof config.routing === "object" ? config.routing : {};
  const fallbackTier = typeof routing.fallbackTier === "string" && Object.hasOwn(config.tiers ?? {}, routing.fallbackTier)
    ? routing.fallbackTier
    : "medium";
  const confidenceThreshold = typeof routing.confidenceThreshold === "number" && routing.confidenceThreshold > 0 && routing.confidenceThreshold <= 1
    ? routing.confidenceThreshold
    : DEFAULT_CONFIDENCE_THRESHOLD;
  const hardEscalateCategories = Array.isArray(routing.hardEscalateCategories)
    ? routing.hardEscalateCategories
    : DEFAULT_HARD_ESCALATE;
  const logFile = typeof routing.logFile === "string" && routing.logFile.trim()
    ? routing.logFile
    : DEFAULT_LOG_FILE;
  return { fallbackTier, confidenceThreshold, hardEscalateCategories, logFile };
}

export async function routeInteractive(config, registry, request, options = {}) {
  // Keep a turn on one physical model across tool calls, retries, and compaction.
  const sticky = request.failed ?? request.previous;
  if (request.reason !== "user" && sticky) return { model: sticky.model, thinkingLevel: sticky.thinkingLevel ?? "medium" };
  request.signal?.throwIfAborted();

  const startedAt = Date.now();
  const policy = routingOptions(config);
  const conversation = request.messages.filter((message) => ["user", "assistant"].includes(message.role)).slice(-6).map((message) => ({
    role: message.role,
    text: (typeof message.content === "string" ? message.content : message.content.filter((part) => part.type === "text").map((part) => part.text).join("\n")).slice(-6000)
  }));

  const eligible = tiers.filter(({ id }) => {
    try { return getTierCandidates(config, registry, id).length > 0; } catch { return false; }
  });
  const canEscalateToMedium = eligible.some(({ id }) => id === "medium");
  const canEscalateToFrontier = eligible.some(({ id }) => id === "frontier");

  let tier = policy.fallbackTier;
  let category;
  let confidence;
  let reason = `fallback to ${policy.fallbackTier}`;
  let escalated = false;
  let fallback = false;

  try {
    const triage = await askTriage(config, registry, { conversation }, eligible, DEFAULT_CATEGORIES, request.signal);
    tier = triage.tier;
    category = triage.category;
    confidence = triage.confidence;
    reason = triage.reason;

    if (tier !== "frontier") {
      if (canEscalateToFrontier && policy.hardEscalateCategories.includes(category)) {
        tier = "frontier";
        escalated = true;
        reason = `hard-escalated category "${category}": ${reason}`;
      } else if (confidence !== undefined && confidence < policy.confidenceThreshold) {
        const nextTier = tier === "fast" && canEscalateToMedium
          ? "medium"
          : canEscalateToFrontier
            ? "frontier"
            : undefined;
        if (nextTier) {
          tier = nextTier;
          escalated = true;
          reason = `low confidence (${confidence.toFixed(2)} < ${policy.confidenceThreshold}): ${reason}`;
        }
      }
    }
  } catch (error) {
    request.signal?.throwIfAborted();
    fallback = true;
    reason = `classification fallback to ${policy.fallbackTier}: ${String(error).slice(0, 200)}`;
  }

  const selected = await chooseTierModel(config, registry, tier, { conversation, category, confidence }, request.signal);
  request.signal?.throwIfAborted();

  const thinkingLevel = resolveThinkingLevel(selected.model, tier, request.thinkingLevel);

  if (options.log !== false) {
    await logRoutingDecision({
      source: "interactive",
      tier,
      selectedModel: selected.modelId,
      thinkingLevel,
      category: category ?? null,
      confidence: confidence ?? null,
      escalated,
      fallback,
      reason,
      latencyMs: Date.now() - startedAt
    }, options.logFile ?? policy.logFile);
  }

  return { model: selected.model, thinkingLevel };
}
