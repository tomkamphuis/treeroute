import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BUS_KG_PER_PAX_KM,
  CAR_FUEL_FACTORS,
  COACH_KG_PER_PAX_KM,
  COACH_MIN_KM,
  FERRY_CAR_KG_PER_PAX_KM,
  FERRY_FOOT_KG_PER_PAX_KM,
  FLIGHT_BANDS,
  FLIGHT_DETOUR_FACTOR,
  NON_CO2_SHARE_OF_TTW,
  TRAIN_DOMESTIC_KG_PER_PAX_KM,
  TRAIN_INTERNATIONAL_KG_PER_PAX_KM,
  applyTripMultiplier,
  busLeg,
  busTripLeg,
  carLeg,
  coachLeg,
  ferryLeg,
  flightBand,
  flightLeg,
  groundModeLegs,
  isInternationalTrip,
  resolveCarFuelInfo,
  sumKg,
  trainLeg,
  walkBikeLeg,
} from "../src/emissions.js";
import { distanceBetween } from "../src/geo.js";
import { AMSTERDAM, BANGKOK, LONDON, ROTTERDAM } from "./helpers.js";

const close = (actual, expected, msg) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, msg ?? `${actual} ≠ ${expected}`);

describe("resolveCarFuelInfo", () => {
  it("returns the factor and label for a known fuel", () => {
    assert.deepEqual(resolveCarFuelInfo("diesel"), { kgPerKm: 0.224, label: "diesel" });
    assert.deepEqual(resolveCarFuelInfo("electric"), CAR_FUEL_FACTORS.electric);
  });
  it("falls back to the average for unknown, missing or inherited keys", () => {
    for (const key of ["kerosene", undefined, "", "toString", "__proto__"]) {
      assert.deepEqual(resolveCarFuelInfo(key), CAR_FUEL_FACTORS.unknown, `key ${key}`);
    }
  });
  it("returns a copy, so callers can't mutate the factor table", () => {
    resolveCarFuelInfo("petrol").kgPerKm = 99;
    assert.equal(CAR_FUEL_FACTORS.petrol.kgPerKm, 0.196);
  });
});

describe("carLeg", () => {
  it("costs per vehicle-km for one car", () => {
    const leg = carLeg("Car", 100, 1, resolveCarFuelInfo("diesel"));
    close(leg.totalKg, 22.4);
    assert.equal(leg.mode, "Car");
    assert.equal(leg.distanceKm, 100);
    assert.equal(leg.detail, "0.224 kg CO2e/vehicle-km (diesel) × 100 km × 1 car");
  });
  it("shares one car between up to 5 travelers", () => {
    assert.equal(carLeg("Car", 100, 5).totalKg, carLeg("Car", 100, 1).totalKg);
  });
  it("adds a second car for the 6th traveler", () => {
    const leg = carLeg("Car", 100, 6);
    close(leg.totalKg, 2 * 0.19 * 100);
    assert.match(leg.detail, /× 2 cars$/);
  });
  it("defaults to the average fuel", () => {
    close(carLeg("Car", 10, 1).totalKg, 1.9);
  });
  it("rejects bad distances and traveler counts", () => {
    assert.throws(() => carLeg("Car", -1, 1), RangeError);
    assert.throws(() => carLeg("Car", NaN, 1), RangeError);
    assert.throws(() => carLeg("Car", 10, 0), RangeError);
  });
});

describe("ferryLeg", () => {
  it("uses the with-car factor by default, per passenger (no sharing)", () => {
    const leg = ferryLeg(100, 3);
    close(leg.totalKg, FERRY_CAR_KG_PER_PAX_KM * 100 * 3);
    assert.equal(leg.mode, "Ferry");
    assert.equal(leg.detail, "0.158 kg CO2e/passenger-km (passenger with car) × 100 km × 3 travelers");
  });
  it("uses the much lower foot-passenger factor", () => {
    const leg = ferryLeg(100, 1, "foot");
    close(leg.totalKg, FERRY_FOOT_KG_PER_PAX_KM * 100);
    assert.match(leg.detail, /foot passenger/);
    assert.match(leg.detail, /1 traveler$/);
  });
  it("rejects an unknown variant instead of silently using the car factor", () => {
    assert.throws(() => ferryLeg(10, 1, "hovercraft"), { name: "RangeError", message: /hovercraft/ });
  });
  it("rejects bad input", () => {
    assert.throws(() => ferryLeg(-5, 1), RangeError);
    assert.throws(() => ferryLeg(5, 2.5), RangeError);
  });
});

describe("trainLeg", () => {
  it("uses the domestic rate", () => {
    const leg = trainLeg(200, 2, false);
    close(leg.totalKg, TRAIN_DOMESTIC_KG_PER_PAX_KM * 200 * 2);
    assert.equal(leg.detail, "0.03 kg CO2e/passenger-km (domestic) × 200 km × 2 travelers");
  });
  it("uses the lower international rate", () => {
    const leg = trainLeg(200, 1, true);
    close(leg.totalKg, TRAIN_INTERNATIONAL_KG_PER_PAX_KM * 200);
    assert.match(leg.detail, /\(international\)/);
  });
  it("rejects bad input", () => {
    assert.throws(() => trainLeg(Infinity, 1, false), RangeError);
    assert.throws(() => trainLeg(10, -1, false), RangeError);
  });
});

describe("busLeg", () => {
  it("costs per passenger-km", () => {
    const leg = busLeg(10, 2);
    close(leg.totalKg, BUS_KG_PER_PAX_KM * 10 * 2);
    assert.equal(leg.mode, "Bus");
    assert.match(leg.detail, /× 10 km × 2 travelers$/);
  });
  it("rejects bad input", () => {
    assert.throws(() => busLeg(-1, 1), RangeError);
    assert.throws(() => busLeg(1, 0), RangeError);
  });
});

describe("coachLeg", () => {
  it("costs per passenger-km at the coach factor", () => {
    const leg = coachLeg(500, 3);
    close(leg.totalKg, COACH_KG_PER_PAX_KM * 500 * 3);
    assert.equal(leg.mode, "Coach");
    assert.equal(leg.icon, "🚌");
    assert.match(leg.detail, /\(coach\) × 500 km × 3 travelers$/);
  });
  it("is cleaner per passenger-km than a city bus", () => {
    assert.ok(COACH_KG_PER_PAX_KM < BUS_KG_PER_PAX_KM);
  });
  it("rejects bad input", () => {
    assert.throws(() => coachLeg(-1, 1), RangeError);
    assert.throws(() => coachLeg(1, 1.5), RangeError);
  });
});

describe("busTripLeg", () => {
  it("takes a city/regional bus up to COACH_MIN_KM", () => {
    assert.equal(busTripLeg(COACH_MIN_KM, 1).mode, "Bus");
  });
  it("takes a coach for longer trips", () => {
    assert.equal(busTripLeg(COACH_MIN_KM + 1, 1).mode, "Coach");
  });
  it("decides by the whole trip, not the leg, when they differ", () => {
    const leg = busTripLeg(40, 1, 400); // a 40 km land leg of a 400 km trip
    assert.equal(leg.mode, "Coach");
    assert.equal(leg.distanceKm, 40);
  });
});

describe("walkBikeLeg", () => {
  it("is always zero emission", () => {
    const leg = walkBikeLeg(4.6);
    assert.equal(leg.totalKg, 0);
    assert.equal(leg.mode, "Walking / cycling");
    assert.match(leg.detail, /× 5 km$/);
  });
  it("rejects a negative distance", () => {
    assert.throws(() => walkBikeLeg(-1), RangeError);
  });
});

describe("flightBand", () => {
  it("picks short-haul below 700 km", () => {
    assert.equal(flightBand(0), FLIGHT_BANDS[0]);
    assert.equal(flightBand(699.9), FLIGHT_BANDS[0]);
  });
  it("picks medium from 700 km up to and including 2500 km", () => {
    assert.equal(flightBand(700), FLIGHT_BANDS[1]);
    assert.equal(flightBand(2500), FLIGHT_BANDS[1]);
  });
  it("picks long-haul beyond 2500 km", () => {
    assert.equal(flightBand(2500.1), FLIGHT_BANDS[2]);
    assert.equal(flightBand(15000), FLIGHT_BANDS[2]);
  });
  it("rejects invalid distances", () => {
    assert.throws(() => flightBand(-1), RangeError);
    assert.throws(() => flightBand(NaN), RangeError);
  });
});

describe("flightLeg", () => {
  it("applies the detour factor and the band for the great-circle distance", () => {
    const leg = flightLeg(AMSTERDAM, LONDON, 2);
    const flightKm = distanceBetween(AMSTERDAM, LONDON) * FLIGHT_DETOUR_FACTOR;
    close(leg.distanceKm, flightKm);
    close(leg.totalKg, 0.234 * flightKm * 2);
    close(leg.nonCo2Kg, 0.202 * NON_CO2_SHARE_OF_TTW * flightKm * 2);
    assert.ok(leg.nonCo2Kg < leg.totalKg, "non-CO2 is a share of the total, not extra");
  });
  it("uses the long-haul factor for Amsterdam–Bangkok", () => {
    const leg = flightLeg(AMSTERDAM, BANGKOK, 1);
    close(leg.totalKg, 0.157 * leg.distanceKm);
  });
  it("tags the route with IATA codes when both are known", () => {
    const leg = flightLeg({ ...AMSTERDAM, code: "AMS" }, { ...LONDON, code: "LHR" }, 1);
    assert.match(leg.detail, /\(AMS→LHR, incl\. routing\) × 1 traveler$/);
  });
  it("leaves the route tag out when a code is missing", () => {
    const leg = flightLeg({ ...AMSTERDAM, code: "AMS" }, LONDON, 1);
    assert.match(leg.detail, /\(incl\. routing\)/);
  });
  it("rejects points without coordinates and bad traveler counts", () => {
    assert.throws(() => flightLeg({ lat: 1 }, LONDON, 1), TypeError);
    assert.throws(() => flightLeg(AMSTERDAM, null, 1), TypeError);
    assert.throws(() => flightLeg(AMSTERDAM, LONDON, 0), RangeError);
  });
});

describe("applyTripMultiplier", () => {
  const leg = { mode: "Flight", distanceKm: 100, totalKg: 50, nonCo2Kg: 10, detail: "d" };
  it("returns the same leg for one-way", () => {
    assert.equal(applyTripMultiplier(leg, 1), leg);
  });
  it("doubles distance, total and non-CO2 for a round trip and notes it", () => {
    assert.deepEqual(applyTripMultiplier(leg, 2), {
      mode: "Flight",
      distanceKm: 200,
      totalKg: 100,
      nonCo2Kg: 20,
      detail: "d × 2 (round trip)",
    });
  });
  it("leaves a missing non-CO2 share missing", () => {
    assert.equal(applyTripMultiplier({ distanceKm: 1, totalKg: 1, detail: "" }, 2).nonCo2Kg, undefined);
  });
  it("does not mutate the original leg", () => {
    applyTripMultiplier(leg, 2);
    assert.equal(leg.totalKg, 50);
  });
  it("rejects a zero, negative or fractional multiplier", () => {
    for (const bad of [0, -2, 1.5]) assert.throws(() => applyTripMultiplier(leg, bad), RangeError);
  });
});

describe("isInternationalTrip", () => {
  it("is true for places in different countries", () => {
    assert.equal(isInternationalTrip(AMSTERDAM, LONDON), true);
  });
  it("is false within one country", () => {
    assert.equal(isInternationalTrip(AMSTERDAM, ROTTERDAM), false);
  });
  it("defaults to domestic when a country code is missing", () => {
    assert.equal(isInternationalTrip({}, LONDON), false);
    assert.equal(isInternationalTrip(AMSTERDAM, { countryCode: null }), false);
  });
});

describe("groundModeLegs", () => {
  const base = {
    straightLineKm: 50,
    travelers: 1,
    carFuelInfo: resolveCarFuelInfo("unknown"),
    isInternationalTrain: false,
  };

  it("returns one car leg for a plain road route", () => {
    const groundInfo = { km: 120, carKm: 120, ferryKm: 0, shuttleKm: 0 };
    const legs = groundModeLegs({ ...base, groundInfo, mode: "car" });
    assert.equal(legs.length, 1);
    assert.equal(legs[0].mode, "Car");
    assert.equal(legs[0].distanceKm, 120);
  });

  it("returns one train leg for train mode", () => {
    const legs = groundModeLegs({ ...base, groundInfo: { km: 120, carKm: 120, ferryKm: 0 }, mode: "train" });
    assert.deepEqual(
      legs.map((l) => l.mode),
      ["Train"],
    );
  });

  it("splits a car route with a ferry into car + car-ferry", () => {
    const groundInfo = { km: 500, carKm: 450, ferryKm: 50, shuttleKm: 0 };
    const legs = groundModeLegs({ ...base, groundInfo, mode: "car" });
    assert.deepEqual(
      legs.map((l) => [l.mode, l.distanceKm]),
      [
        ["Car", 450],
        ["Ferry", 50],
      ],
    );
    assert.match(legs[1].detail, /passenger with car/);
  });

  it("treats a vehicle shuttle as a ferry leg for a car", () => {
    const groundInfo = { km: 540, carKm: 490, ferryKm: 50, shuttleKm: 50 };
    const legs = groundModeLegs({ ...base, groundInfo, mode: "car" });
    assert.deepEqual(
      legs.map((l) => l.mode),
      ["Car", "Ferry"],
    );
  });

  it("folds a vehicle shuttle into the rail distance for a train (Eurostar case)", () => {
    const groundInfo = { km: 540, carKm: 490, ferryKm: 50, shuttleKm: 50 };
    const legs = groundModeLegs({ ...base, groundInfo, mode: "train" });
    assert.deepEqual(
      legs.map((l) => [l.mode, l.distanceKm]),
      [["Train", 540]],
    );
  });

  it("splits a real sea ferry out of a train route as a foot passenger", () => {
    const groundInfo = { km: 900, carKm: 800, ferryKm: 100, shuttleKm: 0 };
    const legs = groundModeLegs({ ...base, groundInfo, mode: "train" });
    assert.deepEqual(
      legs.map((l) => l.mode),
      ["Train", "Ferry"],
    );
    assert.match(legs[1].detail, /foot passenger/);
  });

  it("returns only the ferry when there's (almost) no land portion", () => {
    const groundInfo = { km: 80.5, carKm: 0.5, ferryKm: 80, shuttleKm: 0 };
    assert.deepEqual(
      groundModeLegs({ ...base, groundInfo, mode: "car" }).map((l) => l.mode),
      ["Ferry"],
    );
  });

  it("ignores a ferry segment of 1 km or less", () => {
    const groundInfo = { km: 100, carKm: 99.5, ferryKm: 0.5, shuttleKm: 0 };
    const legs = groundModeLegs({ ...base, groundInfo, mode: "car" });
    assert.deepEqual(
      legs.map((l) => [l.mode, l.distanceKm]),
      [["Car", 100]],
    );
  });

  it("falls back to straight-line distance when there's no road distance", () => {
    const groundInfo = { km: null, carKm: null, ferryKm: null, shuttleKm: null };
    const legs = groundModeLegs({ ...base, groundInfo, mode: "car" });
    assert.equal(legs[0].distanceKm, 50);
  });

  it("returns one coach leg for a long bus trip", () => {
    const legs = groundModeLegs({ ...base, groundInfo: { km: 500, carKm: 500, ferryKm: 0 }, mode: "bus" });
    assert.deepEqual(
      legs.map((l) => [l.mode, l.distanceKm]),
      [["Coach", 500]],
    );
  });

  it("returns one city/regional bus leg for a short bus trip", () => {
    const legs = groundModeLegs({ ...base, groundInfo: { km: 40, carKm: 40, ferryKm: 0 }, mode: "bus" });
    assert.deepEqual(
      legs.map((l) => l.mode),
      ["Bus"],
    );
  });

  it("folds a tunnel shuttle into the road distance for a coach", () => {
    const groundInfo = { km: 540, carKm: 490, ferryKm: 50, shuttleKm: 50 };
    assert.deepEqual(
      groundModeLegs({ ...base, groundInfo, mode: "bus" }).map((l) => [l.mode, l.distanceKm]),
      [["Coach", 540]],
    );
  });

  it("splits a sea ferry out of a coach trip as a foot passenger, still costing the land part as coach", () => {
    // 1200 km overall, but only 60 km by road: the whole trip decides coach vs bus
    const groundInfo = { km: 1200, carKm: 60, ferryKm: 1140, shuttleKm: 0 };
    const legs = groundModeLegs({ ...base, groundInfo, mode: "bus" });
    assert.deepEqual(
      legs.map((l) => [l.mode, l.distanceKm]),
      [
        ["Coach", 60],
        ["Ferry", 1140],
      ],
    );
    assert.match(legs[1].detail, /foot passenger/);
  });

  it("chooses coach vs bus on the straight-line distance when there's no road distance", () => {
    const groundInfo = { km: null, carKm: null, ferryKm: null, shuttleKm: null };
    assert.equal(groundModeLegs({ ...base, straightLineKm: 300, groundInfo, mode: "bus" })[0].mode, "Coach");
  });

  it("rejects modes it can't build", () => {
    assert.throws(() => groundModeLegs({ ...base, groundInfo: { km: 1 }, mode: "flight" }), {
      name: "RangeError",
      message: /car, train or bus, got flight/,
    });
  });
});

describe("sumKg", () => {
  it("adds up every leg's total", () => {
    assert.equal(sumKg([{ totalKg: 1.5 }, { totalKg: 2 }, { totalKg: 0 }]), 3.5);
  });
  it("is zero for no legs", () => {
    assert.equal(sumKg([]), 0);
  });
});
