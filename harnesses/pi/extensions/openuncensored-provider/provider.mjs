export const PROVIDER_ID = "openuncensored";
export const PROVIDER_NAME = "OpenUncensored";
export const DEFAULT_BASE_URL = "https://api.openuncensored.com/v1";
export const API_KEY_ENV_VAR = "OU_API_KEY";
const ALT_API_KEY_ENV_VAR = "OPENUNCENSORED_API_KEY";

const DEFAULT_CONTEXT_WINDOW = 128000;
const DEFAULT_MAX_TOKENS = 16384;

/**
 * @param {unknown} value
 * @returns {number | undefined}
 */
function positiveNumber(value) {
  const num = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(num) && num > 0 ? num : undefined;
}

/**
 * @param {unknown} value
 * @returns {number}
 */
function nonNegativeNumber(value) {
  const num = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

/**
 * Parse a single model entry from OpenUncensored's `/v1/models` response.
 * @param {any} entry
 * @returns {import("@earendil-works/pi-coding-agent").ProviderChatModelConfig | undefined}
 */
export function parseOpenUncensoredModel(entry) {
  if (!entry || typeof entry !== "object" || typeof entry.id !== "string" || !entry.id.trim()) {
    return undefined;
  }

  if (entry.available === false) {
    return undefined;
  }

  if (typeof entry.modality === "string" && entry.modality !== "text") {
    return undefined;
  }

  const id = entry.id.trim();
  const name = typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : id;

  const rawSupportedParams = entry.supported_parameters;
  const supportedParams = Array.isArray(rawSupportedParams)
    ? rawSupportedParams
    : rawSupportedParams && typeof rawSupportedParams === "object"
      ? Array.isArray(rawSupportedParams["/v1/chat/completions"])
        ? rawSupportedParams["/v1/chat/completions"]
        : []
      : [];
  const features = Array.isArray(entry.features) ? entry.features : [];
  const tags = Array.isArray(entry.tags) ? entry.tags : [];
  const reasoning = Boolean(
    entry.reasoning ||
      entry.supports_reasoning ||
      entry.capabilities?.reasoning ||
      features.includes("reasoning") ||
      tags.includes("reasoning") ||
      tags.includes("thinking") ||
      supportedParams.includes("reasoning") ||
      supportedParams.includes("reasoning_effort"),
  );

  const modalities = Array.isArray(entry.architecture?.input_modalities)
    ? entry.architecture.input_modalities
    : Array.isArray(entry.input_modalities)
      ? entry.input_modalities
      : [];
  const supportsImage = Boolean(
    entry.vision ||
      entry.supports_vision ||
      entry.capabilities?.vision ||
      features.includes("image-input") ||
      tags.includes("vision") ||
      modalities.includes("image"),
  );
  /** @type {("text" | "image")[]} */
  const input = supportsImage ? ["text", "image"] : ["text"];

  const contextWindow =
    positiveNumber(entry.context_length) ??
    positiveNumber(entry.context_window) ??
    positiveNumber(entry.contextWindow) ??
    DEFAULT_CONTEXT_WINDOW;

  const maxTokens =
    positiveNumber(entry.max_output_tokens) ??
    positiveNumber(entry.max_completion_tokens) ??
    positiveNumber(entry.max_tokens) ??
    positiveNumber(entry.maxTokens) ??
    DEFAULT_MAX_TOKENS;

  const pricing = entry.pricing ?? entry.cost;
  const cost = pricing && typeof pricing === "object"
    ? {
        input: nonNegativeNumber(
          pricing.input ??
            pricing.input_per_million ??
            (pricing.prompt !== undefined ? Number(pricing.prompt) * 1_000_000 : 0),
        ),
        output: nonNegativeNumber(
          pricing.output ??
            pricing.output_per_million ??
            (pricing.completion !== undefined ? Number(pricing.completion) * 1_000_000 : 0),
        ),
        cacheRead: nonNegativeNumber(
          pricing.cacheRead ??
            pricing.cache_read_input_per_million ??
            (pricing.input_cache_read !== undefined ? Number(pricing.input_cache_read) * 1_000_000 : 0),
        ),
        cacheWrite: nonNegativeNumber(
          pricing.cacheWrite ??
            pricing.cache_write_input_per_million ??
            (pricing.input_cache_write !== undefined ? Number(pricing.input_cache_write) * 1_000_000 : 0),
        ),
      }
    : { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

  return {
    id,
    name,
    api: "openai-completions",
    reasoning,
    ...(reasoning
      ? {
          thinkingLevelMap: {
            low: "low",
            medium: "medium",
            high: "high",
            xhigh: "xhigh",
            max: null,
          },
        }
      : {}),
    input,
    cost,
    contextWindow,
    maxTokens,
  };
}

/**
 * Parse an OpenAI-compatible `/v1/models` JSON payload into Pi model configs.
 * @param {any} payload
 * @returns {import("@earendil-works/pi-coding-agent").ProviderChatModelConfig[]}
 */
export function parseOpenUncensoredModelsResponse(payload) {
  const list = Array.isArray(payload) ? payload : Array.isArray(payload?.data) ? payload.data : [];
  /** @type {import("@earendil-works/pi-coding-agent").ProviderChatModelConfig[]} */
  const models = [];
  const seen = new Set();

  for (const entry of list) {
    const parsed = parseOpenUncensoredModel(entry);
    if (!parsed || seen.has(parsed.id)) continue;
    seen.add(parsed.id);
    models.push(parsed);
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
      cost: chat.cost ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: positiveNumber(chat.contextWindow) ?? DEFAULT_CONTEXT_WINDOW,
      maxTokens: positiveNumber(chat.maxTokens) ?? DEFAULT_MAX_TOKENS,
    });
  }
  return models;
}

/**
 * Create a `refreshModels` callback for `pi.registerProvider("openuncensored", ...)`.
 * @param {{ fetchImpl?: typeof fetch; env?: Record<string, string | undefined> }} [options]
 */
export function createOpenUncensoredRefreshModels(options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const env = options.env ?? process.env;

  /**
   * @param {import("@earendil-works/pi-ai").RefreshModelsContext} context
   * @returns {Promise<import("@earendil-works/pi-coding-agent").ProviderModelConfig[]>}
   */
  return async function refreshOpenUncensoredModels(context) {
    const cached = extractStoredModels(context.stored);
    if (!context.allowNetwork) {
      return /** @type {any} */ (cached.length > 0 ? cached : undefined);
    }

    const apiKey =
      context.credential?.type === "api_key" && context.credential.key
        ? context.credential.key
        : env[API_KEY_ENV_VAR] ?? env[ALT_API_KEY_ENV_VAR];

    if (!apiKey) {
      return /** @type {any} */ (cached.length > 0 ? cached : undefined);
    }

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

      if (!response.ok) {
        return /** @type {any} */ (cached.length > 0 ? cached : undefined);
      }

      const payload = await response.json();
      const models = parseOpenUncensoredModelsResponse(payload);
      if (models.length === 0) {
        return /** @type {any} */ (cached.length > 0 ? cached : undefined);
      }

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
      return /** @type {any} */ (cached.length > 0 ? cached : undefined);
    }
  };
}
