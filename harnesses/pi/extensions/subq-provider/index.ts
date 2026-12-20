import { type ExtensionAPI } from "@earendil-works/pi-coding-agent";

// SubQ (https://docs.subq.ai) - OpenAI-compatible API, bearer-token auth.
// Key from https://console.subq.ai. Use `/login` -> SubQ, or set SUBQ_API_KEY.
const PROVIDER_ID = "subq";
const BASE_URL = "https://api.subq.ai/v1";
const ENV_VAR = "SUBQ_API_KEY";
const FAR_FUTURE = 253402300799000; // API keys do not expire

const zeroCost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

const savantThinkingLevelMap = {
  off: null,
  minimal: null,
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
  max: null,
};

export default function registerSubq(pi: ExtensionAPI) {
  pi.registerProvider(PROVIDER_ID, {
    name: "SubQ",
    baseUrl: BASE_URL,
    api: "openai-completions",
    apiKey: `$${ENV_VAR}`,
    models: [
      {
        type: "chat",
        id: "subq-savant-latest",
        name: "SubQ Savant (latest)",
        reasoning: true,
        thinkingLevelMap: savantThinkingLevelMap,
        input: ["text", "image"],
        cost: zeroCost,
        contextWindow: 4_000_000,
        maxTokens: 32_768,
      },
      {
        type: "chat",
        id: "subq-savant-1.4",
        name: "SubQ Savant 1.4",
        reasoning: true,
        thinkingLevelMap: savantThinkingLevelMap,
        input: ["text", "image"],
        cost: zeroCost,
        contextWindow: 4_000_000,
        maxTokens: 32_768,
      },
    ],
    // Makes SubQ appear in /login: prompts for the API key and stores it.
    oauth: {
      name: "SubQ (API key)",
      async login(callbacks) {
        const key = (
          await callbacks.onPrompt({
            message: "Paste your SubQ API key (console.subq.ai)",
            placeholder: "sk-...",
          })
        ).trim();
        if (!key) throw new Error("No API key provided");
        return { refresh: key, access: key, expires: FAR_FUTURE };
      },
      async refreshToken(credentials) {
        return { ...credentials, expires: FAR_FUTURE };
      },
      getApiKey(credentials) {
        return credentials.access;
      },
    },
  });
}
