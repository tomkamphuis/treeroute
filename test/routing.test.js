import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  GROUND_ROUTE_LOOKUP_MAX_KM,
  ROAD_DETOUR_FALLBACK_FACTOR,
  buildRouteUrl,
  fetchRoadDistanceKm,
  noDistance,
  parseOsrmRoute,
  resolveGroundDistance,
} from "../src/routing.js";
import { AMSTERDAM, LONDON, ROTTERDAM, osrmRoute, stubFetch } from "./helpers.js";

describe("noDistance", () => {
  it("returns an all-null result with the given source", () => {
    assert.deepEqual(noDistance("no-route"), {
      km: null,
      carKm: null,
      ferryKm: null,
      shuttleKm: null,
      source: "no-route",
    });
  });
  it("returns a fresh object each time", () => {
    assert.notEqual(noDistance("x"), noDistance("x"));
  });
});

describe("buildRouteUrl", () => {
  it("puts coordinates in OSRM's lon,lat order and asks for steps", () => {
    assert.equal(
      buildRouteUrl({ lat: 1, lon: 2 }, { lat: 3, lon: 4 }),
      "https://router.project-osrm.org/route/v1/driving/2,1;4,3?overview=false&steps=true",
    );
  });
});

describe("parseOsrmRoute", () => {
  it("converts a plain road route to km", () => {
    assert.deepEqual(parseOsrmRoute(osrmRoute(120000)), {
      km: 120,
      carKm: 120,
      ferryKm: 0,
      shuttleKm: 0,
      source: "routed",
    });
  });

  it("splits out sea-ferry and vehicle-shuttle segments", () => {
    const data = osrmRoute(540000, [
      { distance: 50000, name: "Le Shuttle" },
      { distance: 30000, name: "Harwich - Hoek van Holland" },
    ]);
    assert.deepEqual(parseOsrmRoute(data), { km: 540, carKm: 460, ferryKm: 80, shuttleKm: 50, source: "routed" });
  });

  it("handles a ferry step without a name", () => {
    const data = osrmRoute(100000, [{ distance: 10000 }]);
    assert.equal(parseOsrmRoute(data).shuttleKm, 0);
  });

  it("handles a route without legs or steps", () => {
    const result = parseOsrmRoute({ code: "Ok", routes: [{ distance: 5000 }] });
    assert.deepEqual(result, { km: 5, carKm: 5, ferryKm: 0, shuttleKm: 0, source: "routed" });
    assert.equal(parseOsrmRoute({ code: "Ok", routes: [{ distance: 5000, legs: [{}] }] }).km, 5);
  });

  for (const [desc, data] of [
    ["an error code", { code: "NoRoute", routes: [] }],
    ["no routes array", { code: "Ok" }],
    ["an empty routes array", { code: "Ok", routes: [] }],
    ["null", null],
  ]) {
    it(`reports no-route for ${desc}`, () => {
      assert.equal(parseOsrmRoute(data).source, "no-route");
    });
  }
});

describe("fetchRoadDistanceKm", () => {
  it("fetches and parses the route", async (t) => {
    const { calls } = stubFetch(t, () => ({ json: osrmRoute(78000) }));
    const result = await fetchRoadDistanceKm(ROTTERDAM, AMSTERDAM);
    assert.equal(result.km, 78);
    assert.equal(result.source, "routed");
    assert.match(
      calls[0].url,
      /^https:\/\/router\.project-osrm\.org\/route\/v1\/driving\/4\.4792,51\.9225;4\.8925,52\.3731/,
    );
  });

  it("reports unavailable on an HTTP error", async (t) => {
    stubFetch(t, () => ({ status: 500, json: {} }));
    assert.equal((await fetchRoadDistanceKm(ROTTERDAM, AMSTERDAM)).source, "unavailable");
  });

  it("reports unavailable on a network error", async (t) => {
    stubFetch(t, () => {
      throw new TypeError("fetch failed");
    });
    assert.deepEqual(await fetchRoadDistanceKm(ROTTERDAM, AMSTERDAM), noDistance("unavailable"));
  });
});

describe("resolveGroundDistance", () => {
  it("returns the routed distance", async (t) => {
    stubFetch(t, () => ({ json: osrmRoute(78000) }));
    assert.equal((await resolveGroundDistance(ROTTERDAM, AMSTERDAM, 57)).km, 78);
  });

  it("passes a no-route answer through without estimating", async (t) => {
    stubFetch(t, () => ({ json: { code: "NoRoute" } }));
    assert.deepEqual(await resolveGroundDistance(AMSTERDAM, LONDON, 358), noDistance("no-route"));
  });

  it("estimates from straight-line distance when routing is unavailable", async (t) => {
    stubFetch(t, () => ({ status: 503, json: {} }));
    assert.deepEqual(await resolveGroundDistance(ROTTERDAM, AMSTERDAM, 100), {
      km: 100 * ROAD_DETOUR_FALLBACK_FACTOR,
      carKm: 100 * ROAD_DETOUR_FALLBACK_FACTOR,
      ferryKm: 0,
      shuttleKm: 0,
      source: "estimated",
    });
  });

  it("doesn't call the routing API for trips beyond the lookup limit", async (t) => {
    const { calls } = stubFetch(t, () => ({ json: osrmRoute(1) }));
    const result = await resolveGroundDistance(AMSTERDAM, LONDON, GROUND_ROUTE_LOOKUP_MAX_KM + 1);
    assert.deepEqual(result, noDistance("unavailable"));
    assert.equal(calls.length, 0);
  });
});
