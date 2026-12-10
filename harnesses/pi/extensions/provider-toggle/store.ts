import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AgentSession } from "@earendil-works/pi-coding-agent";

type ThinkingLevel = NonNullable<AgentSession["scopedModels"][number]["thinkingLevel"]>;

export type SavedScope = {
  id: string;
  position: number;
  thinkingLevel?: ThinkingLevel;
}[] | null;

const thinkingLevels: readonly ThinkingLevel[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
const markerName = (provider: string) => `${Buffer.from(provider).toString("base64url")}.json`;

function isMissing(error: unknown) {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT";
}

function isSavedScope(value: unknown): value is SavedScope {
  return value === null || (Array.isArray(value) && value.every((entry) =>
    entry && typeof entry.id === "string" && Number.isSafeInteger(entry.position) && entry.position >= 0 &&
    (entry.thinkingLevel === undefined || thinkingLevels.includes(entry.thinkingLevel))));
}

export async function readDisabledProviders(directory: string) {
  const disabled = new Map<string, SavedScope>();
  const names = await readdir(directory).catch((error: unknown) => {
    if (isMissing(error)) return [];
    throw error;
  });
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    const raw = await readFile(join(directory, name), "utf8").catch((error: unknown) => {
      if (isMissing(error)) return undefined; // Another Pi instance enabled it.
      throw error;
    });
    if (raw === undefined) continue;
    const state = JSON.parse(raw);
    if (!state || typeof state.provider !== "string" || markerName(state.provider) !== name || !isSavedScope(state.scope)) {
      throw new Error(`Invalid provider toggle state in ${name}.`);
    }
    disabled.set(state.provider, state.scope);
  }
  return disabled;
}

export async function saveProviderToggle(directory: string, provider: string, scope: SavedScope | undefined) {
  const marker = join(directory, markerName(provider));
  if (scope === undefined) {
    await rm(marker, { force: true });
    return;
  }

  // Independent provider files avoid overwriting changes from another Pi instance.
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = join(directory, `${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, `${JSON.stringify({ provider, scope })}\n`, { flag: "wx", mode: 0o600 });
    await rename(temporary, marker);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}
