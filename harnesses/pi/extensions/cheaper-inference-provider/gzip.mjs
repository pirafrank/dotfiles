import { gzipSync } from "node:zlib";

export const TARGET_HOST = "api.cheaperinference.com";
export const MIN_COMPRESS_BYTES = 1024; // Skip tiny payloads where gzip adds overhead
export const MAX_COMPRESSED_BYTES = 4.5 * 1024 * 1024; // Cheaper Inference 4.5 MB cap

const WRAPPED_FLAG = "__cheaperInferenceGzipWrapped";

/**
 * @param {string | URL | Request} input
 * @returns {string}
 */
function resolveUrlString(input) {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

/**
 * @param {typeof fetch} originalFetch
 * @param {{ targetHost?: string; minCompressBytes?: number; maxCompressedBytes?: number }} [options]
 * @returns {typeof fetch}
 */
export function createCheaperInferenceGzipFetch(originalFetch, options = {}) {
  const targetHost = options.targetHost ?? TARGET_HOST;
  const minCompressBytes = options.minCompressBytes ?? MIN_COMPRESS_BYTES;
  const maxCompressedBytes = options.maxCompressedBytes ?? MAX_COMPRESSED_BYTES;

  /** @type {typeof fetch} */
  const wrappedFetch = async (input, init) => {
    const urlStr = resolveUrlString(input);

    let isTarget = false;
    try {
      isTarget = new URL(urlStr).hostname === targetHost;
    } catch {
      isTarget = false;
    }

    if (!isTarget || !init?.body || typeof init.body !== "string") {
      return originalFetch(input, init);
    }

    const headers = new Headers(init.headers);
    if (headers.has("content-encoding")) {
      return originalFetch(input, init);
    }

    const rawBytes = Buffer.byteLength(init.body, "utf8");
    if (rawBytes < minCompressBytes) {
      return originalFetch(input, init);
    }

    const compressed = gzipSync(Buffer.from(init.body, "utf8"), { level: 6 });

    // Only use gzip if it actually shrinks the body and fits within 4.5 MB
    if (compressed.byteLength >= rawBytes || compressed.byteLength > maxCompressedBytes) {
      return originalFetch(input, init);
    }

    headers.set("Content-Encoding", "gzip");
    headers.delete("Content-Length");

    return originalFetch(input, {
      ...init,
      headers,
      body: compressed,
    });
  };

  Object.defineProperty(wrappedFetch, WRAPPED_FLAG, {
    value: true,
    enumerable: false,
  });

  return wrappedFetch;
}

/**
 * @param {{ fetch: typeof fetch }} [target]
 * @param {{ targetHost?: string; minCompressBytes?: number; maxCompressedBytes?: number }} [options]
 * @returns {() => void}
 */
export function installCheaperInferenceGzip(target = globalThis, options = {}) {
  const originalFetch = target.fetch;
  if (/** @type {any} */ (originalFetch)?.[WRAPPED_FLAG]) {
    return () => {};
  }

  const wrappedFetch = createCheaperInferenceGzipFetch(originalFetch, options);
  target.fetch = wrappedFetch;

  return () => {
    if (target.fetch === wrappedFetch) {
      target.fetch = originalFetch;
    }
  };
}
