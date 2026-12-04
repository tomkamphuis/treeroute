import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HttpError, fetchWithTimeout } from "../src/http.js";
import { hangingFetch, stubFetch } from "./helpers.js";

describe("HttpError", () => {
  it("carries the status and a readable message", () => {
    const err = new HttpError(503, "https://x.test/a");
    assert.ok(err instanceof Error);
    assert.equal(err.name, "HttpError");
    assert.equal(err.status, 503);
    assert.equal(err.message, "HTTP 503 from https://x.test/a");
  });
});

describe("fetchWithTimeout", () => {
  it("resolves to the parsed JSON body", async (t) => {
    stubFetch(t, () => ({ json: { ok: 1 } }));
    assert.deepEqual(await fetchWithTimeout("https://x.test", { timeoutMs: 1000 }), { ok: 1 });
  });

  it("resolves to text with as: 'text'", async (t) => {
    stubFetch(t, () => ({ text: "a,b\n1,2" }));
    assert.equal(await fetchWithTimeout("https://x.test", { timeoutMs: 1000, as: "text" }), "a,b\n1,2");
  });

  it("passes extra init options and an abort signal to fetch", async (t) => {
    const { calls } = stubFetch(t, () => ({ json: {} }));
    await fetchWithTimeout("https://x.test", { timeoutMs: 1000, headers: { Accept: "application/json" } });
    assert.deepEqual(calls[0].init.headers, { Accept: "application/json" });
    assert.ok(calls[0].init.signal instanceof AbortSignal);
  });

  it("rejects with HttpError on a non-2xx status", async (t) => {
    stubFetch(t, () => ({ status: 429, json: {} }));
    await assert.rejects(fetchWithTimeout("https://x.test", { timeoutMs: 1000 }), { name: "HttpError", status: 429 });
  });

  it("rejects when the network fails", async (t) => {
    stubFetch(t, () => {
      throw new TypeError("fetch failed");
    });
    await assert.rejects(fetchWithTimeout("https://x.test", { timeoutMs: 1000 }), /fetch failed/);
  });

  it("rejects when the body isn't valid JSON", async (t) => {
    stubFetch(t, () => ({ json: new SyntaxError("Unexpected token <") }));
    await assert.rejects(fetchWithTimeout("https://x.test", { timeoutMs: 1000 }), SyntaxError);
  });

  it("aborts once the timeout passes", async (t) => {
    hangingFetch(t);
    await assert.rejects(fetchWithTimeout("https://x.test", { timeoutMs: 20 }), { name: "AbortError" });
  });

  it("rejects a missing or invalid timeout before fetching", async (t) => {
    const { calls } = stubFetch(t, () => ({ json: {} }));
    for (const timeoutMs of [undefined, 0, -1, NaN]) {
      await assert.rejects(fetchWithTimeout("https://x.test", { timeoutMs }), RangeError);
    }
    await assert.rejects(fetchWithTimeout("https://x.test"), RangeError);
    assert.equal(calls.length, 0);
  });
});
