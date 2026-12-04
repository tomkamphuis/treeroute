// ---- HTTP -------------------------------------------------------------------
// Every external call (Photon, OSRM, OurAirports) needs the same thing: a
// hard timeout covering the whole request — headers AND body, so a stalled
// download can't hang a calculation forever — and a non-2xx status treated
// as a failure rather than parsed as if it were data.

export class HttpError extends Error {
  constructor(status, url) {
    super(`HTTP ${status} from ${url}`);
    this.name = "HttpError";
    this.status = status;
  }
}

// Resolves to the parsed body (JSON by default, or text with as: "text").
// Rejects with HttpError on a non-2xx status, an AbortError on timeout, or
// whatever fetch/parsing itself throws.
/**
 * @typedef {RequestInit & { timeoutMs: number, as?: "json" | "text" }} FetchOptions
 */

/**
 * @param {string} url
 * @param {FetchOptions} [options]
 * @returns {Promise<any>}
 */
export async function fetchWithTimeout(url, { timeoutMs, as = "json", ...init } = /** @type {FetchOptions} */ ({})) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new RangeError(`timeoutMs must be a positive number, got ${timeoutMs}`);
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await globalThis.fetch(url, { ...init, signal: controller.signal });
    if (!response.ok) throw new HttpError(response.status, url);
    return as === "text" ? await response.text() : await response.json();
  } finally {
    clearTimeout(timeoutId);
  }
}
