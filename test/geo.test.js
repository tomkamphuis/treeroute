import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { distanceBetween, haversineKm, toRad } from "../src/geo.js";
import { AMSTERDAM, LONDON } from "./helpers.js";

describe("toRad", () => {
  it("converts degrees to radians", () => {
    assert.equal(toRad(0), 0);
    assert.equal(toRad(180), Math.PI);
    assert.equal(toRad(-90), -Math.PI / 2);
  });
});

describe("haversineKm", () => {
  it("is zero for the same point", () => {
    assert.equal(haversineKm(52, 4, 52, 4), 0);
  });
  it("matches the known Amsterdam–London great-circle distance (~358 km)", () => {
    const km = haversineKm(AMSTERDAM.lat, AMSTERDAM.lon, LONDON.lat, LONDON.lon);
    assert.ok(Math.abs(km - 358) < 2, `got ${km}`);
  });
  it("is symmetric", () => {
    assert.equal(haversineKm(10, 20, -30, 40), haversineKm(-30, 40, 10, 20));
  });
  it("gives half the circumference for antipodal points", () => {
    assert.ok(Math.abs(haversineKm(0, 0, 0, 180) - Math.PI * 6371) < 1e-6);
  });
  it("crosses the antimeridian the short way", () => {
    assert.ok(haversineKm(0, 179, 0, -179) < 300);
  });
  it("returns NaN for non-numeric input rather than a plausible-looking number", () => {
    assert.ok(Number.isNaN(haversineKm(NaN, 0, 0, 0)));
  });
});

describe("distanceBetween", () => {
  it("measures between two { lat, lon } points", () => {
    assert.equal(distanceBetween(AMSTERDAM, LONDON), haversineKm(AMSTERDAM.lat, AMSTERDAM.lon, LONDON.lat, LONDON.lon));
  });
  it("throws when a point is missing", () => {
    assert.throws(() => distanceBetween(null, LONDON), TypeError);
  });
});
