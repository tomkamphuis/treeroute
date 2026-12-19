import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BUS_FEASIBLE_MAX_KM } from "../src/comparison.js";
import { FERRY_PLAUSIBLE_MAX_KM, LOCAL_TRAIN_CAVEAT_MAX_KM, feasibilityWarning } from "../src/warnings.js";

const routed = (mode, km, extra = {}) => ({
  mode,
  groundKm: km,
  groundSource: "routed",
  straightLineKm: km * 0.8,
  ...extra,
});

describe("feasibilityWarning — flight", () => {
  it("is null when airports and transfers were found", () => {
    assert.equal(
      feasibilityWarning({
        mode: "flight",
        originTransfer: { source: "routed" },
        destinationTransfer: { source: "routed" },
      }),
      null,
    );
  });
  it("explains a failed airport lookup", () => {
    const w = feasibilityWarning({ mode: "flight", airportLookupFailed: true });
    assert.equal(w.level, "info");
    assert.match(w.text, /Couldn't find a specific airport/);
  });
  it("explains an estimated airport transfer at either end", () => {
    for (const key of ["originTransfer", "destinationTransfer"]) {
      const w = feasibilityWarning({ mode: "flight", [key]: { source: "estimated" } });
      assert.match(w.text, /airport transfer/);
    }
  });
});

describe("feasibilityWarning — ferry", () => {
  it("warns that a very long ferry crossing isn't real", () => {
    const w = feasibilityWarning({ mode: "ferry", straightLineKm: FERRY_PLAUSIBLE_MAX_KM + 1 });
    assert.equal(w.level, "warning");
    assert.match(w.text, /^⚠️ 1001 km is far beyond/);
  });
  it("otherwise reminds that the crossing isn't verified", () => {
    const w = feasibilityWarning({ mode: "ferry", straightLineKm: 200 });
    assert.equal(w.level, "info");
    assert.match(w.text, /assumes a direct ferry crossing exists/);
  });
});

describe("feasibilityWarning — car and train", () => {
  it("warns when no road route exists", () => {
    const w = feasibilityWarning({ mode: "car", groundKm: null, groundSource: "no-route", straightLineKm: 300 });
    assert.equal(w.level, "warning");
    assert.match(w.text, /No drivable/);
  });
  it("warns about an unrealistic car distance", () => {
    const w = feasibilityWarning(routed("car", 1600));
    assert.equal(w.level, "warning");
    assert.match(w.text, /1600 km in one go isn't a realistic direct car trip/);
  });
  it("warns about an unrealistic train distance", () => {
    assert.match(feasibilityWarning(routed("train", 2600)).text, /train journey/);
  });
  it("warns about an unrealistic distance even when it was too far to route", () => {
    const w = feasibilityWarning({ mode: "car", groundKm: null, groundSource: "unavailable", straightLineKm: 5000 });
    assert.equal(w.level, "warning");
    assert.match(w.text, /5000 km in one go/);
  });
  it("explains an estimated road distance", () => {
    const w = feasibilityWarning({ mode: "car", groundKm: 130, groundSource: "estimated", straightLineKm: 100 });
    assert.equal(w.level, "info");
    assert.match(w.text, /road distance \(130 km\) is estimated/);
  });
  it("is null for a normal routed car trip", () => {
    assert.equal(feasibilityWarning(routed("car", 50)), null);
  });
  it("explains a sea crossing on a train route", () => {
    const w = feasibilityWarning(routed("train", 900, { hasFerryCrossing: true }));
    assert.match(w.text, /real sea crossing/);
  });
  it("adds the unverified-line caveat to a short local train hop", () => {
    const w = feasibilityWarning(routed("train", LOCAL_TRAIN_CAVEAT_MAX_KM));
    assert.match(w.text, /local hop/);
  });
  it("is null for a longer train trip", () => {
    assert.equal(feasibilityWarning(routed("train", LOCAL_TRAIN_CAVEAT_MAX_KM + 1)), null);
  });
});

describe("feasibilityWarning — bus", () => {
  it("notes that no bus line is confirmed for a normal bus trip", () => {
    const w = feasibilityWarning(routed("bus", 600));
    assert.equal(w.level, "info");
    assert.match(w.text, /can't confirm a bus or coach line/);
  });
  it("explains the ferry on a bus route that crosses the sea", () => {
    const w = feasibilityWarning(routed("bus", 900, { hasFerryCrossing: true }));
    assert.match(w.text, /coaches take the ferry/);
  });
  it("warns about an unrealistic bus distance", () => {
    const w = feasibilityWarning(routed("bus", BUS_FEASIBLE_MAX_KM + 1));
    assert.equal(w.level, "warning");
    assert.match(w.text, /isn't a realistic direct bus journey/);
  });
  it("gives the no-route and estimated-distance notes priority, like other ground modes", () => {
    assert.match(feasibilityWarning({ ...routed("bus", 50), groundSource: "no-route" }).text, /No drivable/);
    assert.match(feasibilityWarning({ ...routed("bus", 50), groundSource: "estimated" }).text, /is estimated/);
  });
});

describe("feasibilityWarning — invalid mode", () => {
  it("throws for an unknown mode", () => {
    assert.throws(() => feasibilityWarning({ mode: "rocket" }), { name: "RangeError", message: /rocket/ });
  });
});
