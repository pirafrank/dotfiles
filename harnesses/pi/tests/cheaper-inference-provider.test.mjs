import test from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { randomBytes } from "node:crypto";
import {
  TARGET_HOST,
  MIN_COMPRESS_BYTES,
  createCheaperInferenceGzipFetch,
  installCheaperInferenceGzip,
} from "../extensions/cheaper-inference-provider/gzip.mjs";
import {
  PROVIDER_ID,
  PROVIDER_NAME,
  DEFAULT_BASE_URL,
  API_KEY_ENV_VAR,
  parseCheaperInferenceModelsResponse,
  createCheaperInferenceRefreshModels,
} from "../extensions/cheaper-inference-provider/provider.mjs";
const { composeModelProvider } = await import(
  new URL("./core/provider-composer.js", import.meta.resolve("@earendil-works/pi-coding-agent"))
);
const { getSupportedThinkingLevels } = await import(
  import.meta.resolve("@earendil-works/pi-ai")
);

function makeRecorder() {
  const calls = [];
  const mockFetch = async (input, init) => {
    calls.push({ input, init });
    return new Response("ok", { status: 200 });
  };
  return { calls, mockFetch };
}

test("compresses large JSON POST bodies to api.cheaperinference.com and updates headers", async () => {
  const { calls, mockFetch } = makeRecorder();
  const wrapped = createCheaperInferenceGzipFetch(mockFetch);
  const body = JSON.stringify({
    model: "test-model",
    messages: [{ role: "user", content: "hello world ".repeat(200) }],
  });
  assert.ok(Buffer.byteLength(body, "utf8") >= MIN_COMPRESS_BYTES);

  await wrapped(`https://${TARGET_HOST}/v1/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Content-Length": String(Buffer.byteLength(body, "utf8")),
      Authorization: "Bearer test-token",
    },
    body,
  });

  assert.equal(calls.length, 1);
  const [{ init }] = calls;
  assert.ok(Buffer.isBuffer(init.body));
  assert.equal(init.headers.get("content-encoding"), "gzip");
  assert.equal(init.headers.get("content-length"), null);
  assert.equal(init.headers.get("authorization"), "Bearer test-token");
  assert.ok(init.body.byteLength < Buffer.byteLength(body, "utf8"));
  assert.equal(gunzipSync(init.body).toString("utf8"), body);
});

test("bypasses non-target hosts, small bodies, existing content-encoding, and non-string bodies", async () => {
  const { calls, mockFetch } = makeRecorder();
  const wrapped = createCheaperInferenceGzipFetch(mockFetch);
  const largeBody = JSON.stringify({ text: "a".repeat(2048) });

  // Non-target host
  await wrapped("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    body: largeBody,
  });
  assert.equal(calls[0].init.body, largeBody);

  // Small payload below threshold
  const smallBody = JSON.stringify({ ping: true });
  await wrapped(`https://${TARGET_HOST}/v1/chat/completions`, {
    method: "POST",
    body: smallBody,
  });
  assert.equal(calls[1].init.body, smallBody);

  // Already has content-encoding
  await wrapped(`https://${TARGET_HOST}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Encoding": "br" },
    body: largeBody,
  });
  assert.equal(calls[2].init.body, largeBody);

  // Non-string body (Uint8Array)
  const binaryBody = new Uint8Array(2048);
  await wrapped(`https://${TARGET_HOST}/v1/chat/completions`, {
    method: "POST",
    body: binaryBody,
  });
  assert.equal(calls[3].init.body, binaryBody);

  // Invalid URL
  await wrapped("not-a-valid-url", {
    method: "POST",
    body: largeBody,
  });
  assert.equal(calls[4].init.body, largeBody);
});

test("supports URL and Request inputs", async () => {
  const { calls, mockFetch } = makeRecorder();
  const wrapped = createCheaperInferenceGzipFetch(mockFetch);
  const body = JSON.stringify({ text: "compressible ".repeat(200) });

  await wrapped(new URL(`https://${TARGET_HOST}/v1/responses`), {
    method: "POST",
    body,
  });
  assert.equal(calls[0].init.headers.get("content-encoding"), "gzip");

  await wrapped(new Request(`https://${TARGET_HOST}/v1/responses`), {
    method: "POST",
    body,
  });
  assert.equal(calls[1].init.headers.get("content-encoding"), "gzip");
});

test("skips compression when gzip does not shrink payload or exceeds maxCompressedBytes", async () => {
  const { calls, mockFetch } = makeRecorder();
  const wrapped = createCheaperInferenceGzipFetch(mockFetch, {
    maxCompressedBytes: 50,
  });

  // High-entropy base64 payload that compresses poorly / exceeds 50-byte cap
  const body = randomBytes(1200).toString("base64");
  await wrapped(`https://${TARGET_HOST}/v1/chat/completions`, {
    method: "POST",
    body,
  });
  assert.equal(calls[0].init.body, body);
});

test("installCheaperInferenceGzip guards against duplicate wrapping and restores on cleanup", () => {
  const originalFetch = async () => new Response("ok");
  const target = { fetch: originalFetch };

  const restoreFirst = installCheaperInferenceGzip(target);
  const firstWrapped = target.fetch;
  assert.notEqual(firstWrapped, originalFetch);

  // Second install should be a no-op
  const restoreSecond = installCheaperInferenceGzip(target);
  assert.equal(target.fetch, firstWrapped);

  // Calling second restore should not clobber the first wrapper
  restoreSecond();
  assert.equal(target.fetch, firstWrapped);

  // Calling first restore restores originalFetch
  restoreFirst();
  assert.equal(target.fetch, originalFetch);
});

test("cheaper-inference provider exposes /login API key flow via Pi provider composition", async () => {
  const provider = composeModelProvider(
    PROVIDER_ID,
    undefined,
    { getProvider: () => undefined },
    {
      name: PROVIDER_NAME,
      baseUrl: DEFAULT_BASE_URL,
      api: "openai-completions",
      apiKey: `$${API_KEY_ENV_VAR}`,
      refreshModels: createCheaperInferenceRefreshModels(),
    },
  );

  assert.equal(provider.id, PROVIDER_ID);
  assert.equal(provider.name, PROVIDER_NAME);
  assert.equal(provider.baseUrl, DEFAULT_BASE_URL);
  assert.equal(typeof provider.auth.apiKey?.login, "function");

  const prompts = [];
  const credential = await provider.auth.apiKey.login({
    signal: new AbortController().signal,
    prompt: async (request) => {
      prompts.push(request);
      return "ci-secret-key";
    },
  });
  assert.deepEqual(credential, { type: "api_key", key: "ci-secret-key" });
  assert.equal(prompts[0].type, "secret");
});

test("parseCheaperInferenceModelsResponse maps OpenAI-compatible /v1/models entries", () => {
  const models = parseCheaperInferenceModelsResponse({
    data: [
      {
        id: "deepseek/deepseek-r1",
        name: "DeepSeek R1",
        context_length: 163840,
        max_output_tokens: 32768,
        supported_parameters: ["reasoning"],
        architecture: { input_modalities: ["text", "image"] },
        pricing: { prompt: "0.0000005", completion: "0.000002" },
      },
      { id: "deepseek/deepseek-r1" }, // duplicate should be skipped
      { id: "qwen/qwen3-coder" },
      { invalid: true },
    ],
  });

  assert.equal(models.length, 2);
  assert.equal(models[0].id, "deepseek/deepseek-r1");
  assert.equal(models[0].name, "DeepSeek R1");
  assert.equal(models[0].reasoning, true);
  assert.deepEqual(models[0].thinkingLevelMap, {
    low: "low",
    medium: "medium",
    high: "high",
    xhigh: "xhigh",
    max: null,
  });
  assert.deepEqual(models[0].input, ["text", "image"]);
  assert.equal(models[0].contextWindow, 163840);
  assert.equal(models[0].maxTokens, 32768);
  assert.equal(models[0].cost.input, 0.5);
  assert.equal(models[0].cost.output, 2);

  assert.equal(models[1].id, "qwen/qwen3-coder");
  assert.equal(models[1].reasoning, false);
  assert.equal(models[1].thinkingLevelMap, undefined);
  assert.deepEqual(models[1].input, ["text"]);
});

test("parseCheaperInferenceModelsResponse parses CheaperInference capabilities, features, endpoint-keyed supported_parameters, and per-million pricing", () => {
  const models = parseCheaperInferenceModelsResponse({
    data: [
      {
        id: "muse-glimmer-1.5",
        context_length: 1048576,
        max_output_tokens: 1048576,
        capabilities: {
          vision: true,
          reasoning: true,
          streaming: true,
        },
        features: ["image-input", "reasoning", "tool-use"],
        pricing: {
          input_per_million: "0.297000",
          output_per_million: "1.188000",
          cache_read_input_per_million: "0.039600",
          cache_write_input_per_million: "0.297000",
        },
        supported_parameters: {
          "/v1/chat/completions": ["max_tokens", "temperature", "reasoning", "include_reasoning"],
        },
      },
      {
        id: "supported-param-only",
        supported_parameters: {
          "/v1/chat/completions": ["reasoning"],
        },
      },
      {
        id: "plain-text-model",
        capabilities: {
          vision: false,
          reasoning: false,
        },
        features: ["tool-use"],
        supported_parameters: {
          "/v1/chat/completions": ["max_tokens", "temperature"],
        },
      },
    ],
  });

  assert.equal(models.length, 3);
  assert.equal(models[0].id, "muse-glimmer-1.5");
  assert.equal(models[0].reasoning, true);
  assert.deepEqual(models[0].thinkingLevelMap, {
    low: "low",
    medium: "medium",
    high: "high",
    xhigh: "xhigh",
    max: null,
  });
  assert.ok(getSupportedThinkingLevels(models[0]).includes("xhigh"));
  assert.ok(!getSupportedThinkingLevels(models[0]).includes("max"));
  assert.deepEqual(models[0].input, ["text", "image"]);
  assert.equal(models[0].cost.input, 0.297);
  assert.equal(models[0].cost.output, 1.188);
  assert.equal(models[0].cost.cacheRead, 0.0396);
  assert.equal(models[0].cost.cacheWrite, 0.297);

  assert.equal(models[1].id, "supported-param-only");
  assert.equal(models[1].reasoning, true);
  assert.deepEqual(models[1].input, ["text"]);

  assert.equal(models[2].id, "plain-text-model");
  assert.equal(models[2].reasoning, false);
  assert.equal(models[2].thinkingLevelMap, undefined);
  assert.deepEqual(models[2].input, ["text"]);
});

test("refreshModels fetches and persists catalog with stored API key and falls back to cache offline", async () => {
  const requests = [];
  const published = [];
  const mockFetch = async (url, init) => {
    requests.push({ url, init });
    return new Response(
      JSON.stringify({
        data: [
          {
            id: "ci/model-a",
            context_length: 64000,
            capabilities: { reasoning: true },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const refresh = createCheaperInferenceRefreshModels({ fetchImpl: mockFetch, env: {} });
  const signal = new AbortController().signal;

  // Unauthenticated with no cache returns undefined (preserves models.json models)
  const unauth = await refresh({
    allowNetwork: true,
    signal,
    publish: async (pub) => {
      published.push(pub);
      return true;
    },
  });
  assert.equal(unauth, undefined);
  assert.equal(requests.length, 0);

  // Authenticated fetch succeeds and persists models
  const fetched = await refresh({
    allowNetwork: true,
    signal,
    credential: { type: "api_key", key: "ci-key-123" },
    publish: async (pub) => {
      published.push(pub);
      return true;
    },
  });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, `${DEFAULT_BASE_URL}/models`);
  assert.equal(requests[0].init.headers.Authorization, "Bearer ci-key-123");
  assert.equal(fetched.length, 1);
  assert.equal(fetched[0].id, "ci/model-a");
  assert.equal(published.length, 1);
  assert.equal(published[0].persist.models[0].provider, PROVIDER_ID);

  // Offline init restores cached models without network calls
  const offline = await refresh({
    allowNetwork: false,
    signal,
    stored: published[0].persist,
    publish: async () => true,
  });
  assert.equal(requests.length, 1);
  assert.equal(offline.length, 1);
  assert.equal(offline[0].id, "ci/model-a");
  assert.equal(offline[0].reasoning, true);
  assert.equal(offline[0].thinkingLevelMap?.xhigh, "xhigh");
});
