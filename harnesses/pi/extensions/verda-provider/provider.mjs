// Verda Inference (https://docs.verda.com/inference/) - OpenAI-compatible API
// at https://inference.verda.com/v1 with bearer-token auth.
// Pricing is only exposed in the Console, so costs default to 0 here.

export const PROVIDER_ID = "verda";
export const PROVIDER_NAME = "Verda";
export const DEFAULT_BASE_URL = "https://inference.verda.com/v1";
export const API_KEY_ENV_VAR = "VERDA_API_KEY";
const ALT_API_KEY_ENV_VAR = "VERDA_INFERENCE_API_KEY";

export const DEFAULT_CONTEXT_WINDOW = 1_048_576;
export const DEFAULT_MAX_TOKENS = 32_768;

const zeroCost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

// Verda reasoning efforts: none, low, high, max (no minimal/medium/xhigh).
// Map Pi levels onto what the API accepts; `null` hides a level.
export const reasoningLevelMap = {
  off: "none",
  minimal: null,
  low: "low",
  medium: null,
  high: "high",
  xhigh: null,
  max: "max",
};

// GLM 5.4 always reasons: `none` is not accepted, so hide "off".
export const alwaysReasoningLevelMap = {
  off: null,
  minimal: null,
  low: "low",
  medium: null,
  high: "high",
  xhigh: null,
  max: "max",
};

/**
 * @typedef {object} VerdaKnownModel
 * @property {string} id
 * @property {string} name
 * @property {boolean} reasoning
 * @property {Record<string, string | null>} thinkingLevelMap
 * @property {("text" | "image")[]} input
 * @property {{ input: number; output: number; cacheRead: number; cacheWrite: number }} cost
 * @property {number} contextWindow
 * @property {number} maxTokens
 */

/**
 * Static catalog of Verda Inference models (docs.verda.com/inference/models).
 * Keep in sync with the Verda docs; refreshed live entries from /v1/models
 * only override id/name and fill in defaults for unknown models.
 * @type {VerdaKnownModel[]}
 */
export const KNOWN_MODELS = [
  {
    id: "kimi-k3-1-pro",
    name: "Kimi K3.1 Pro",
    reasoning: true,
    thinkingLevelMap: reasoningLevelMap,
    input: ["text", "image"],
    cost: zeroCost,
    contextWindow: DEFAULT_CONTEXT_WINDOW,
    maxTokens: 65_536,
  },
  {
    id: "glm-5-4",
    name: "GLM 5.4",
    reasoning: true,
    thinkingLevelMap: alwaysReasoningLevelMap,
    input: ["text", "image"],
    cost: zeroCost,
    contextWindow: DEFAULT_CONTEXT_WINDOW,
    maxTokens: 131_072,
  },
  {
    id: "deepseek-4-1-flash-1214",
    name: "DeepSeek V4.1 Flash 1214",
    reasoning: true,
    thinkingLevelMap: reasoningLevelMap,
    input: ["text", "image"],
    cost: zeroCost,
    contextWindow: DEFAULT_CONTEXT_WINDOW,
    maxTokens: 131_072,
  },
  {
    id: "deepseek-4-1-flash-1017",
    name: "DeepSeek V4.1 Flash 1017 (deprecated 2027-01-15)",
    reasoning: true,
    thinkingLevelMap: reasoningLevelMap,
    input: ["text", "image"],
    cost: zeroCost,
    contextWindow: DEFAULT_CONTEXT_WINDOW,
    maxTokens: 65_536,
  },
];

/**
 * @param {unknown} value
 * @returns {number | undefined}
 */
function positiveNumber(value) {
  const num = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(num) && num > 0 ? num : undefined;
}

/**
 * Build a Pi model config for a model ID returned by Verda /v1/models,
 * preferring specs from the static catalog.
 * @param {any} entry
 * @returns {import("@earendil-works/pi-coding-agent").ProviderChatModelConfig}
 */
export function buildVerdaModel(entry) {
  const id = typeof entry?.id === "string" && entry.id.trim() ? entry.id.trim() : "";
  const known = KNOWN_MODELS.find((model) => model.id === id);
  const base = known ?? {
    id,
    name: typeof entry?.name === "string" && entry.name.trim() ? entry.name.trim() : id,
    reasoning: true,
    thinkingLevelMap: reasoningLevelMap,
    input: /** @type {("text" | "image")[]} */ (["text"]),
    cost: zeroCost,
    contextWindow: DEFAULT_CONTEXT_WINDOW,
    maxTokens: DEFAULT_MAX_TOKENS,
  };

  return {
    id,
    name: base.name,
    api: "openai-completions",
    reasoning: Boolean(base.reasoning),
    ...(base.reasoning ? { thinkingLevelMap: base.thinkingLevelMap ?? reasoningLevelMap } : {}),
    input: base.input,
    cost: base.cost ?? zeroCost,
    contextWindow:
      positiveNumber(entry?.context_length) ??
      positiveNumber(entry?.context_window) ??
      base.contextWindow,
    maxTokens:
      positiveNumber(entry?.max_output_tokens) ??
      positiveNumber(entry?.max_completion_tokens) ??
      positiveNumber(entry?.max_tokens) ??
      base.maxTokens,
  };
}

/**
 * Parse a Verda OpenAI-style `/v1/models` payload into Pi model configs.
 * @param {any} payload
 * @returns {import("@earendil-works/pi-coding-agent").ProviderChatModelConfig[]}
 */
export function parseVerdaModelsResponse(payload) {
  const list = Array.isArray(payload) ? payload : Array.isArray(payload?.data) ? payload.data : [];
  /** @type {import("@earendil-works/pi-coding-agent").ProviderChatModelConfig[]} */
  const models = [];
  const seen = new Set();

  for (const entry of list) {
    if (!entry || typeof entry !== "object" || typeof entry.id !== "string" || !entry.id.trim()) continue;
    const id = entry.id.trim();
    if (seen.has(id)) continue;
    seen.add(id);
    models.push(buildVerdaModel({ ...entry, id }));
  }

  return models;
}

/**
 * Extract previously persisted chat models from Pi's ModelsStore snapshot.
 * @param {import("@earendil-works/pi-ai").ModelsStoreEntry | undefined} stored
 * @returns {import("@earendil-works/pi-coding-agent").ProviderChatModelConfig[]}
 */
export function extractStoredModels(stored) {
  if (!stored || !Array.isArray(stored.models)) return [];
  /** @type {import("@earendil-works/pi-coding-agent").ProviderChatModelConfig[]} */
  const models = [];
  for (const model of stored.models) {
    if (!model || typeof model !== "object" || typeof model.id !== "string") continue;
    if ("type" in model && model.type !== undefined && model.type !== "chat") continue;
    const chat = /** @type {any} */ (model);
    models.push({
      id: chat.id,
      name: typeof chat.name === "string" && chat.name ? chat.name : chat.id,
      api: chat.api ?? "openai-completions",
      reasoning: Boolean(chat.reasoning),
      ...(chat.thinkingLevelMap && typeof chat.thinkingLevelMap === "object"
        ? { thinkingLevelMap: chat.thinkingLevelMap }
        : {}),
      input: Array.isArray(chat.input) && chat.input.length > 0 ? chat.input : ["text"],
      cost: chat.cost ?? zeroCost,
      contextWindow: positiveNumber(chat.contextWindow) ?? DEFAULT_CONTEXT_WINDOW,
      maxTokens: positiveNumber(chat.maxTokens) ?? DEFAULT_MAX_TOKENS,
    });
  }
  return models;
}

/**
 * Create a `refreshModels` callback for `pi.registerProvider("verda", ...)`.
 * Verda /v1/models lists only the models the project may call, so results are
 * used as-is; falls back to the persisted cache or the static catalog.
 * @param {{ fetchImpl?: typeof fetch; env?: Record<string, string | undefined> }} [options]
 */
export function createVerdaRefreshModels(options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const env = options.env ?? process.env;

  /**
   * @param {import("@earendil-works/pi-ai").RefreshModelsContext} context
   * @returns {Promise<import("@earendil-works/pi-coding-agent").ProviderModelConfig[]>}
   */
  return async function refreshVerdaModels(context) {
    const cached = extractStoredModels(context.stored);
    const fallback = () => {
      if (cached.length > 0) return /** @type {any} */ (cached);
      if (!context.allowNetwork) return /** @type {any} */ (undefined);
      return KNOWN_MODELS.map((model) => ({ ...model, api: "openai-completions" }));
    };

    const apiKey =
      context.credential?.type === "api_key" && context.credential.key
        ? context.credential.key
        : env[API_KEY_ENV_VAR] ?? env[ALT_API_KEY_ENV_VAR];

    if (!apiKey) return fallback();

    const baseUrl = (context.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");

    try {
      const response = await fetchImpl(`${baseUrl}/models`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json",
        },
        signal: context.signal,
      });

      if (!response.ok) return fallback();

      const payload = await response.json();
      const models = parseVerdaModelsResponse(payload);
      if (models.length === 0) return fallback();

      await context.publish({
        persist: {
          models: models.map((model) => ({
            ...model,
            api: model.api ?? "openai-completions",
            provider: PROVIDER_ID,
            baseUrl,
          })),
          checkedAt: Date.now(),
        },
      });

      return models;
    } catch (error) {
      if (context.signal.aborted) throw error;
      return fallback();
    }
  };
}