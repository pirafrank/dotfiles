import { type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { installCheaperInferenceGzip } from "./gzip.mjs";
import {
  API_KEY_ENV_VAR,
  DEFAULT_BASE_URL,
  PROVIDER_ID,
  PROVIDER_NAME,
  createCheaperInferenceRefreshModels,
} from "./provider.mjs";

export default function registerCheaperInference(pi: ExtensionAPI) {
  const restore = installCheaperInferenceGzip(globalThis);

  pi.registerProvider(PROVIDER_ID, {
    name: PROVIDER_NAME,
    baseUrl: DEFAULT_BASE_URL,
    api: "openai-completions",
    apiKey: `$${API_KEY_ENV_VAR}`,
    refreshModels: createCheaperInferenceRefreshModels(),
  });

  pi.on("session_shutdown", () => {
    restore();
  });
}
