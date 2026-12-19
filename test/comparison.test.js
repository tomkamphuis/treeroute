import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ALT_MIN_SAVINGS_PCT,
  BUS_FEASIBLE_MAX_KM,
  CAR_FEASIBLE_MAX_KM,
  SHORT_TRIP_MAX_KM,
  TRAIN_FEASIBLE_MAX_KM,
  WALK_MAX_KM,
  buildShortTripOptions,
  findGreenerAlternative,
  scenarioTotals,
} from "../src/comparison.js";
import { BUS_KG_PER_PAX_KM, COACH_KG_PER_PAX_KM, resolveCarFuelInfo } from "../src/emissions.js";

const avgCar = resolveCarFuelInfo("unknown");
const input = { travelers: 1, carFuelInfo: avgCar, isInternationalTrain: false, tripMultiplier: 1 };

describe("scenarioTotals", () => {
  it("includes car, train and bus within their feasible ranges", () => {
    const totals = scenarioTotals({ ...input, groundKm: 100 });
    assert.deepEqual(Object.keys(totals).sort(), ["bus", "car", "train"]);
    assert.ok(Math.abs(totals.car - 19) < 1e-9);
    assert.ok(Math.abs(totals.train - 3) < 1e-9);
    assert.ok(Math.abs(totals.bus - BUS_KG_PER_PAX_KM * 100) < 1e-9, "100 km is still a regional bus");
  });
  it("costs a longer bus trip as a coach", () => {
    assert.ok(Math.abs(scenarioTotals({ ...input, groundKm: 600 }).bus - COACH_KG_PER_PAX_KM * 600) < 1e-9);
  });
  it("drops the car beyond its feasible range but keeps train and bus", () => {
    assert.deepEqual(Object.keys(scenarioTotals({ ...input, groundKm: CAR_FEASIBLE_MAX_KM + 1 })).sort(), [
      "bus",
      "train",
    ]);
  });
  it("drops the bus beyond its feasible range but keeps the train", () => {
    assert.deepEqual(Object.keys(scenarioTotals({ ...input, groundKm: BUS_FEASIBLE_MAX_KM + 1 })), ["train"]);
  });
  it("drops both beyond the train's feasible range", () => {
    assert.deepEqual(scenarioTotals({ ...input, groundKm: TRAIN_FEASIBLE_MAX_KM + 1 }), {});
  });
  it("is empty without a road distance", () => {
    assert.deepEqual(scenarioTotals({ ...input, groundKm: null }), {});
  });
  it("applies the round-trip multiplier", () => {
    assert.equal(
      scenarioTotals({ ...input, groundKm: 100, tripMultiplier: 2 }).car,
      scenarioTotals({ ...input, groundKm: 100 }).car * 2,
    );
  });
});

describe("findGreenerAlternative", () => {
  it("suggests the train instead of driving when it saves enough", () => {
    const alt = findGreenerAlternative({ ...input, primaryMode: "car", primaryTotalKg: 19, groundKm: 100 });
    assert.equal(alt.mode, "train");
    assert.ok(Math.abs(alt.totalKg - 3) < 1e-9);
    assert.ok(Math.abs(alt.savingsPct - 16 / 19) < 1e-9);
  });
  it("never suggests the mode already chosen", () => {
    assert.equal(findGreenerAlternative({ ...input, primaryMode: "train", primaryTotalKg: 3, groundKm: 100 }), null);
  });
  it("returns null when the saving is below the threshold", () => {
    // train costs 3 kg; a primary of 3.5 kg saves only ~14%
    assert.ok((3.5 - 3) / 3.5 < ALT_MIN_SAVINGS_PCT);
    assert.equal(findGreenerAlternative({ ...input, primaryMode: "flight", primaryTotalKg: 3.5, groundKm: 100 }), null);
  });
  it("picks the lowest of several cheaper alternatives", () => {
    const alt = findGreenerAlternative({ ...input, primaryMode: "flight", primaryTotalKg: 500, groundKm: 100 });
    assert.equal(alt.mode, "train");
  });
  it("considers the bus alongside the train and picks whichever is lowest", () => {
    const totals = scenarioTotals({ ...input, groundKm: 600 });
    const alt = findGreenerAlternative({ ...input, primaryMode: "car", primaryTotalKg: totals.car, groundKm: 600 });
    assert.equal(alt.totalKg, Math.min(totals.train, totals.bus));
    assert.equal(alt.mode, totals.bus < totals.train ? "bus" : "train");
  });
  it("suggests the bus when it's the only cheaper option", () => {
    // Beyond driving range, and the train is the primary: only the bus is left to compare.
    const alt = findGreenerAlternative({
      ...input,
      primaryMode: "train",
      primaryTotalKg: 100,
      groundKm: CAR_FEASIBLE_MAX_KM + 1,
    });
    assert.equal(alt.mode, "bus");
  });
  it("can suggest an alternative to a bus trip, never the bus itself", () => {
    const alt = findGreenerAlternative({ ...input, primaryMode: "bus", primaryTotalKg: 10.4, groundKm: 100 });
    assert.equal(alt.mode, "train");
  });
  it("returns null without a road distance", () => {
    assert.equal(
      findGreenerAlternative({ ...input, primaryMode: "flight", primaryTotalKg: 500, groundKm: null }),
      null,
    );
  });
  it("returns null for a zero or invalid primary total instead of dividing by zero", () => {
    for (const kg of [0, -1, NaN]) {
      assert.equal(findGreenerAlternative({ ...input, primaryMode: "car", primaryTotalKg: kg, groundKm: 100 }), null);
    }
  });
});

describe("buildShortTripOptions", () => {
  const base = { ...input, straightLineKm: 3 };
  it("lists walking, bus and local train for a very short trip, cheapest first", () => {
    const legs = buildShortTripOptions({ ...base, groundKm: 4 });
    assert.deepEqual(
      legs.map((l) => l.mode),
      ["Walking / cycling", "Local train", "Bus"],
    );
  });
  it("drops walking beyond the walking limit", () => {
    const legs = buildShortTripOptions({ ...base, groundKm: WALK_MAX_KM + 1 });
    assert.deepEqual(
      legs.map((l) => l.mode),
      ["Local train", "Bus"],
    );
  });
  it("returns nothing beyond the short-trip limit", () => {
    assert.deepEqual(buildShortTripOptions({ ...base, groundKm: SHORT_TRIP_MAX_KM + 0.1 }), []);
  });
  it("falls back to straight-line distance without a road distance", () => {
    const legs = buildShortTripOptions({ ...base, groundKm: null });
    assert.ok(legs.every((l) => l.distanceKm === 3));
  });
  it("applies the round-trip multiplier to every option", () => {
    const legs = buildShortTripOptions({ ...base, groundKm: 10, tripMultiplier: 2 });
    assert.ok(legs.every((l) => l.distanceKm === 20 && l.detail.endsWith("(round trip)")));
  });
  it("throws on an invalid traveler count", () => {
    assert.throws(() => buildShortTripOptions({ ...base, groundKm: 10, travelers: 0 }), RangeError);
  });
});
