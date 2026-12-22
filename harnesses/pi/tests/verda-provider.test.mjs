import test from "node:test";
import assert from "node:assert/strict";
import {
  PROVIDER_ID,
  PROVIDER_NAME,
  DEFAULT_BASE_URL,
  API_KEY_ENV_VAR,
  KNOWN_MODELS,
  parseVerdaModelsResponse,
  createVerdaRefreshModels,
} from "../extensions/verda-provider/provider.mjs";
const { composeModelProvider } = await import(
  new URL("./core/provider-composer.js", import.meta.resolve("@earendil-works/pi-coding-agent"))
);
const { getSupportedThinkingLevels } = await import(
  import.meta.resolve("@earendil-works/pi-ai")
);

test("verda provider exposes /login API key flow via Pi provider composition", async () => {
  const provider = composeModelProvider(
    PROVIDER_ID,
    undefined,
    { getProvider: () => undefined },
    {
      name: PROVIDER_NAME,
      baseUrl: DEFAULT_BASE_URL,
      api: "openai-completions",
      apiKey: `$${API_KEY_ENV_VAR}`,
      oauth: {
        name: "Verda (API key)",
        async login(callbacks) {
          const key = (
            await callbacks.onPrompt({
              message: "Paste your Verda inference API key (console.verda.com)",
              placeholder: "verda-...",
            })
          ).trim();
          if (!key) throw new Error("No API key provided");
          return { refresh: key, access: key, expires: 253402300799000 };
        },
        async refreshToken(credentials) {
          return { ...credentials, expires: 253402300799000 };
        },
        getApiKey(credentials) {
          return credentials.access;
        },
      },
    },
  );

  assert.equal(provider.id, PROVIDER_ID);
  assert.equal(provider.name, PROVIDER_NAME);
  assert.equal(provider.baseUrl, DEFAULT_BASE_URL);
  assert.equal(typeof provider.auth.apiKey?.login, "function");

  const credential = await provider.auth.apiKey.login({
    signal: new AbortController().signal,
    prompt: async () => "verda-secret-key",
  });
  assert.deepEqual(credential, { type: "api_key", key: "verda-secret-key" });
});

test("parseVerdaModelsResponse keeps catalog specs for known Verda models", () => {
  const models = parseVerdaModelsResponse({
    data: [
      { id: "kimi-k3-1-pro" },
      { id: "glm-5-4" },
      { id: "some-future-model" }, // unknown model gets safe defaults
      { id: "kimi-k3-1-pro" }, // duplicate skipped
      { invalid: true },
    ],
  });

  assert.equal(models.length, 3);

  const kimi = models.find((m) => m.id === "kimi-k3-1-pro");
  assert.equal(kimi.name, "Kimi K3.1 Pro");
  assert.equal(kimi.reasoning, true);
  assert.deepEqual(kimi.input, ["text", "image"]);
  assert.equal(kimi.contextWindow, 1_048_576);
  assert.ok(getSupportedThinkingLevels(kimi).includes("max"));
  assert.ok(!getSupportedThinkingLevels(kimi).includes("medium"));

  const glm = models.find((m) => m.id === "glm-5-4");
  assert.equal(glm.maxTokens, 131_072);
  assert.ok(!getSupportedThinkingLevels(glm).includes("off"));

  const future = models.find((m) => m.id === "some-future-model");
  assert.equal(future.name, "some-future-model");
  assert.deepEqual(future.input, ["text"]);
  assert.equal(future.contextWindow, 1_048_576);
});

test("known Verda models cover the documented catalog", () => {
  const ids = KNOWN_MODELS.map((model) => model.id);
  assert.deepEqual(ids, [
    "kimi-k3-1-pro",
    "glm-5-4",
    "deepseek-4-1-flash-1214",
    "deepseek-4-1-flash-1017",
  ]);
  for (const model of KNOWN_MODELS) {
    assert.equal(model.api, undefined);
    assert.ok(model.contextWindow > 0);
    assert.ok(model.maxTokens > 0);
  }
});

test("refreshModels fetches and persists catalog with stored API key and falls back offline", async () => {
  const requests = [];
  const published = [];
  const mockFetch = async (url, init) => {
    requests.push({ url, init });
    return new Response(
      JSON.stringify({ data: [{ id: "kimi-k3-1-pro" }, { id: "glm-5-4" }] }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const refresh = createVerdaRefreshModels({ fetchImpl: mockFetch, env: {} });
  const signal = new AbortController().signal;

  // No credential: falls back to the static catalog without hitting the network.
  const noKey = await refresh({
    allowNetwork: true,
    signal,
    publish: async (pub) => {
      published.push(pub);
      return true;
    },
  });
  assert.equal(requests.length, 0);
  assert.equal(noKey.length, KNOWN_MODELS.length);

  // Offline without any cache: nothing usable to return.
  const offlineNoKey = await refresh({
    allowNetwork: false,
    signal,
    publish: async (pub) => {
      published.push(pub);
      return true;
    },
  });
  assert.equal(offlineNoKey, undefined);

  const fetched = await refresh({
    allowNetwork: true,
    signal,
    credential: { type: "api_key", key: "verda-key-123" },
    publish: async (pub) => {
      published.push(pub);
      return true;
    },
  });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, `${DEFAULT_BASE_URL}/models`);
  assert.equal(requests[0].init.headers.Authorization, "Bearer verda-key-123");
  assert.equal(fetched.length, 2);
  assert.equal(published.length, 1);
  assert.equal(published[0].persist.models[0].provider, PROVIDER_ID);

  // Offline with a persisted cache returns the cached models.
  const offline = await refresh({
    allowNetwork: false,
    signal,
    stored: published[0].persist,
    publish: async () => true,
  });
  assert.equal(requests.length, 1);
  assert.equal(offline.length, 2);
  assert.equal(offline[0].id, "kimi-k3-1-pro");
});