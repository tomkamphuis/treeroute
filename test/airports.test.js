import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  AIRPORTS_URL,
  fetchScheduledAirports,
  findNearestAirport,
  loadScheduledAirports,
  nearestAirport,
  parseAirportsJson,
  resetAirportCache,
} from "../src/airports.js";
import { stubFetch } from "./helpers.js";

const DATA = {
  airports: [
    ["Amsterdam Airport Schiphol", "AMS", 52.3086, 4.7639],
    ["Twente Airport", "", 52.27, 6.87],
  ],
};

beforeEach(() => resetAirportCache());

describe("parseAirportsJson", () => {
  it("reads [name, code, lat, lon] rows, with a missing code as null", () => {
    assert.deepEqual(parseAirportsJson(DATA), [
      { name: "Amsterdam Airport Schiphol", code: "AMS", lat: 52.3086, lon: 4.7639 },
      { name: "Twente Airport", code: null, lat: 52.27, lon: 6.87 },
    ]);
  });
  it("skips malformed rows", () => {
    const data = {
      airports: [null, "x", [1, "AMS", 1, 2], ["No lat", "X", null, 2], ["NaN", "X", NaN, 2], ["Ok", null, 1, 2]],
    };
    assert.deepEqual(parseAirportsJson(data), [{ name: "Ok", code: null, lat: 1, lon: 2 }]);
  });
  for (const [desc, bad] of [
    ["null", null],
    ["an object without airports", { rows: [] }],
    ["airports that isn't a list", { airports: {} }],
  ]) {
    it(`throws for ${desc}`, () => {
      assert.throws(() => parseAirportsJson(bad), { name: "TypeError" });
    });
  }
});

describe("nearestAirport", () => {
  const airports = parseAirportsJson(DATA);
  it("picks the closest airport", () => {
    assert.equal(nearestAirport(52.36, 6.59, airports).name, "Twente Airport"); // Wierden
    assert.equal(nearestAirport(52.37, 4.89, airports).name, "Amsterdam Airport Schiphol");
  });
  it("returns null for an empty list", () => {
    assert.equal(nearestAirport(0, 0, []), null);
  });
});

describe("fetchScheduledAirports", () => {
  it("loads and parses data/airports.json from the site itself", async (t) => {
    const { calls } = stubFetch(t, () => ({ json: DATA }));
    assert.equal((await fetchScheduledAirports()).length, 2);
    assert.equal(calls[0].url, AIRPORTS_URL);
    assert.match(AIRPORTS_URL, /\/data\/airports\.json$/);
  });
  it("rejects on an HTTP error", async (t) => {
    stubFetch(t, () => ({ status: 404, json: {} }));
    await assert.rejects(fetchScheduledAirports(), { name: "HttpError", status: 404 });
  });
});

describe("loadScheduledAirports", () => {
  it("downloads the dataset only once per session", async (t) => {
    const { calls } = stubFetch(t, () => ({ json: DATA }));
    const [a, b] = await Promise.all([loadScheduledAirports(), loadScheduledAirports()]);
    await loadScheduledAirports();
    assert.equal(a, b);
    assert.equal(calls.length, 1);
  });
  it("doesn't cache a failure, so the next call retries", async (t) => {
    let attempt = 0;
    stubFetch(t, () => (++attempt === 1 ? { status: 500, json: {} } : { json: DATA }));
    await assert.rejects(loadScheduledAirports());
    assert.equal((await loadScheduledAirports()).length, 2);
    assert.equal(attempt, 2);
  });
});

describe("resetAirportCache", () => {
  it("forces the next load to download again", async (t) => {
    const { calls } = stubFetch(t, () => ({ json: DATA }));
    await loadScheduledAirports();
    resetAirportCache();
    await loadScheduledAirports();
    assert.equal(calls.length, 2);
  });
});

describe("findNearestAirport", () => {
  it("returns the nearest scheduled airport", async (t) => {
    stubFetch(t, () => ({ json: DATA }));
    assert.equal((await findNearestAirport(52.36, 6.59)).name, "Twente Airport");
  });
  it("returns null when the dataset can't be loaded", async (t) => {
    stubFetch(t, () => {
      throw new TypeError("fetch failed");
    });
    assert.equal(await findNearestAirport(52.36, 6.59), null);
  });
});
