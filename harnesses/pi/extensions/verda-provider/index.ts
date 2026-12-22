import { type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  API_KEY_ENV_VAR,
  DEFAULT_BASE_URL,
  PROVIDER_ID,
  PROVIDER_NAME,
  KNOWN_MODELS,
  createVerdaRefreshModels,
} from "./provider.mjs";

// Verda Inference (https://verda.com/inference) - OpenAI-compatible API,
// bearer-token auth. Create an inference API key in the Console under
// Inference > Models, or set VERDA_API_KEY. Use `/login` -> Verda.
const FAR_FUTURE = 253402300799000; // API keys do not expire

export default function registerVerda(pi: ExtensionAPI) {
  pi.registerProvider(PROVIDER_ID, {
    name: PROVIDER_NAME,
    baseUrl: DEFAULT_BASE_URL,
    api: "openai-completions",
    apiKey: `$${API_KEY_ENV_VAR}`,
    models: KNOWN_MODELS.map((model) => ({ type: "chat", ...model })),
    refreshModels: createVerdaRefreshModels(),
    // Makes Verda appear in /login: prompts for the API key and stores it.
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