import test from "node:test";
import assert from "node:assert/strict";
import {
  PROVIDER_ID,
  PROVIDER_NAME,
  DEFAULT_BASE_URL,
  API_KEY_ENV_VAR,
  parseOpenUncensoredModelsResponse,
  createOpenUncensoredRefreshModels,
} from "../extensions/openuncensored-provider/provider.mjs";
const { composeModelProvider } = await import(
  new URL("./core/provider-composer.js", import.meta.resolve("@earendil-works/pi-coding-agent"))
);
const { getSupportedThinkingLevels } = await import(
  import.meta.resolve("@earendil-works/pi-ai")
);

test("openuncensored provider exposes /login API key flow via Pi provider composition", async () => {
  const provider = composeModelProvider(
    PROVIDER_ID,
    undefined,
    { getProvider: () => undefined },
    {
      name: PROVIDER_NAME,
      baseUrl: DEFAULT_BASE_URL,
      api: "openai-completions",
      apiKey: `$${API_KEY_ENV_VAR}`,
      refreshModels: createOpenUncensoredRefreshModels(),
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
      return "ou-secret-key";
    },
  });
  assert.deepEqual(credential, { type: "api_key", key: "ou-secret-key" });
  assert.equal(prompts[0].type, "secret");
});

test("parseOpenUncensoredModelsResponse parses OpenUncensored /v1/models entries and filters unavailable/non-text models", () => {
  const models = parseOpenUncensoredModelsResponse({
    data: [
      {
        id: "abliterated-large-flash",
        modality: "text",
        input_modalities: ["text", "image"],
        context_length: 1000000,
        pricing: { prompt: "0.000001", completion: "0.000002" },
        tags: ["vision"],
        available: true,
      },
      { id: "abliterated-large-flash" }, // duplicate should be skipped
      {
        id: "unavailable-model",
        modality: "text",
        available: false,
      },
      {
        id: "image-gen-model",
        modality: "image",
        available: true,
      },
      {
        id: "reasoning-model",
        modality: "text",
        tags: ["reasoning"],
        available: true,
        context_length: 262144,
        pricing: { prompt: "0.000003", completion: "0.000005" },
      },
      { invalid: true },
    ],
  });

  assert.equal(models.length, 2);
  assert.equal(models[0].id, "abliterated-large-flash");
  assert.equal(models[0].reasoning, false);
  assert.deepEqual(models[0].input, ["text", "image"]);
  assert.equal(models[0].contextWindow, 1000000);
  assert.equal(models[0].cost.input, 1);
  assert.equal(models[0].cost.output, 2);

  assert.equal(models[1].id, "reasoning-model");
  assert.equal(models[1].reasoning, true);
  assert.ok(getSupportedThinkingLevels(models[1]).includes("xhigh"));
  assert.ok(!getSupportedThinkingLevels(models[1]).includes("max"));
  assert.equal(models[1].cost.input, 3);
  assert.equal(models[1].cost.output, 5);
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
            id: "abliterated-large-v2",
            modality: "text",
            available: true,
            context_length: 1000000,
            pricing: { prompt: "0.000003", completion: "0.000005" },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const refresh = createOpenUncensoredRefreshModels({ fetchImpl: mockFetch, env: {} });
  const signal = new AbortController().signal;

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

  const fetched = await refresh({
    allowNetwork: true,
    signal,
    credential: { type: "api_key", key: "ou-key-123" },
    publish: async (pub) => {
      published.push(pub);
      return true;
    },
  });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, `${DEFAULT_BASE_URL}/models`);
  assert.equal(requests[0].init.headers.Authorization, "Bearer ou-key-123");
  assert.equal(fetched.length, 1);
  assert.equal(fetched[0].id, "abliterated-large-v2");
  assert.equal(published.length, 1);
  assert.equal(published[0].persist.models[0].provider, PROVIDER_ID);

  const offline = await refresh({
    allowNetwork: false,
    signal,
    stored: published[0].persist,
    publish: async () => true,
  });
  assert.equal(requests.length, 1);
  assert.equal(offline.length, 1);
  assert.equal(offline[0].id, "abliterated-large-v2");
});
