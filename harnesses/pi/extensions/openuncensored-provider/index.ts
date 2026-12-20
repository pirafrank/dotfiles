import { type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  API_KEY_ENV_VAR,
  DEFAULT_BASE_URL,
  PROVIDER_ID,
  PROVIDER_NAME,
  createOpenUncensoredRefreshModels,
} from "./provider.mjs";

export default function registerOpenUncensored(pi: ExtensionAPI) {
  pi.registerProvider(PROVIDER_ID, {
    name: PROVIDER_NAME,
    baseUrl: DEFAULT_BASE_URL,
    api: "openai-completions",
    apiKey: `$${API_KEY_ENV_VAR}`,
    refreshModels: createOpenUncensoredRefreshModels(),
  });
}
