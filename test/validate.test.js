import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assertCoordinates, assertNonNegativeNumber, assertPositiveInteger } from "../src/validate.js";

describe("assertNonNegativeNumber", () => {
  it("accepts zero and positive finite numbers", () => {
    assert.doesNotThrow(() => assertNonNegativeNumber(0, "x"));
    assert.doesNotThrow(() => assertNonNegativeNumber(12.5, "x"));
  });

  for (const bad of [-1, NaN, Infinity, "5", null, undefined]) {
    it(`throws a RangeError naming the argument for ${String(bad)}`, () => {
      assert.throws(() => assertNonNegativeNumber(bad, "distanceKm"), { name: "RangeError", message: /distanceKm/ });
    });
  }
});

describe("assertPositiveInteger", () => {
  it("accepts whole numbers of at least 1", () => {
    assert.doesNotThrow(() => assertPositiveInteger(1, "n"));
    assert.doesNotThrow(() => assertPositiveInteger(42, "n"));
  });

  for (const bad of [0, -3, 1.5, NaN, "2", null]) {
    it(`throws a RangeError for ${String(bad)}`, () => {
      assert.throws(() => assertPositiveInteger(bad, "travelers"), { name: "RangeError", message: /travelers/ });
    });
  }
});

describe("assertCoordinates", () => {
  it("accepts a point with numeric lat and lon", () => {
    const point = { lat: 52, lon: 4, label: "x" };
    assert.doesNotThrow(() => assertCoordinates(point, "origin"));
  });

  for (const [desc, bad] of [
    ["null", null],
    ["missing lon", { lat: 1 }],
    ["string lat", { lat: "1", lon: 2 }],
    ["NaN lon", { lat: 1, lon: NaN }],
    ["infinite lat", { lat: Infinity, lon: 2 }],
  ]) {
    it(`throws a TypeError for ${desc}`, () => {
      assert.throws(() => assertCoordinates(bad, "origin"), { name: "TypeError", message: /origin/ });
    });
  }
});
