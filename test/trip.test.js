import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { resetAirportCache } from "../src/airports.js";
import { resolveCarFuelInfo } from "../src/emissions.js";
import {
  CAR_DIRECT_MAX_KM,
  TRAIN_DIRECT_MAX_KM,
  buildFlightLegs,
  buildTripLegs,
  calculateTrip,
  chooseAutoMode,
  pointToPointDistance,
  resolvePrimaryMode,
  tripMultiplierFor,
  validateTripInput,
} from "../src/trip.js";
import { AMSTERDAM, BANGKOK, LONDON, ROTTERDAM, osrmRoute, stubFetch } from "./helpers.js";

const AIRPORTS_CSV = [
  '"type","name","latitude_deg","longitude_deg","scheduled_service","iata_code"',
  '"large_airport","Schiphol",52.3086,4.7639,"yes","AMS"',
  '"large_airport","Suvarnabhumi",13.69,100.75,"yes","BKK"',
  '"large_airport","Heathrow",51.47,-0.4543,"yes","LHR"',
].join("\n");

// A fake internet: OSRM answers with `routeKm` (or an error status), the
// airports dataset with AIRPORTS_CSV (or an error).
function stubServices(t, { routeKm = 100, routeStatus = 200, ferrySteps = [], airportsStatus = 200 } = {}) {
  return stubFetch(t, (url) => {
    if (url.includes("router.project-osrm.org")) return { status: routeStatus, json: osrmRoute(routeKm * 1000, ferrySteps) };
    if (url.includes("ourairports")) return { status: airportsStatus, text: AIRPORTS_CSV };
    throw new Error(`unexpected request: ${url}`);
  });
}

beforeEach(() => resetAirportCache());

describe("chooseAutoMode", () => {
  it("drives up to the car threshold", () => {
    assert.equal(chooseAutoMode(10), "car");
    assert.equal(chooseAutoMode(CAR_DIRECT_MAX_KM), "car");
  });
  it("takes the train up to the train threshold", () => {
    assert.equal(chooseAutoMode(CAR_DIRECT_MAX_KM + 1), "train");
    assert.equal(chooseAutoMode(TRAIN_DIRECT_MAX_KM), "train");
  });
  it("flies beyond that, or when there's no road route", () => {
    assert.equal(chooseAutoMode(TRAIN_DIRECT_MAX_KM + 1), "flight");
    assert.equal(chooseAutoMode(null), "flight");
    assert.equal(chooseAutoMode(undefined), "flight");
  });
});

describe("resolvePrimaryMode", () => {
  it("uses auto mode for 'auto' or no choice", () => {
    assert.equal(resolvePrimaryMode("auto", 50), "car");
    assert.equal(resolvePrimaryMode(undefined, 500), "train");
    assert.equal(resolvePrimaryMode("", null), "flight");
  });
  it("keeps an explicit mode", () => {
    for (const mode of ["car", "train", "ferry", "flight"]) assert.equal(resolvePrimaryMode(mode, 50), mode);
  });
  it("rejects an unknown mode", () => {
    assert.throws(() => resolvePrimaryMode("bus", 50), { name: "RangeError", message: /bus/ });
  });
});

describe("tripMultiplierFor", () => {
  it("is 1 one-way and 2 for a round trip", () => {
    assert.equal(tripMultiplierFor("oneway"), 1);
    assert.equal(tripMultiplierFor("round"), 2);
  });
  it("rejects an unknown trip type", () => {
    assert.throws(() => tripMultiplierFor("triple"), RangeError);
    assert.throws(() => tripMultiplierFor("constructor"), RangeError);
  });
});

describe("pointToPointDistance", () => {
  it("routes between the two points", async (t) => {
    stubServices(t, { routeKm: 21 });
    assert.equal((await pointToPointDistance(AMSTERDAM, ROTTERDAM)).km, 21);
  });
});

describe("buildFlightLegs", () => {
  const fuel = resolveCarFuelInfo("unknown");

  it("flies between the nearest airports with car transfers either side", async (t) => {
    stubServices(t, { routeKm: 20 });
    const result = await buildFlightLegs(AMSTERDAM, BANGKOK, 1, fuel);
    assert.deepEqual(result.legs.map((l) => l.mode), ["Car to Schiphol", "Flight", "Car from Suvarnabhumi"]);
    assert.equal(result.legs[0].distanceKm, 20);
    assert.match(result.legs[1].detail, /AMS→BKK/);
    assert.equal(result.airportLookupFailed, false);
    assert.equal(result.originAirport.code, "AMS");
    assert.equal(result.destinationTransfer.source, "routed");
  });

  it("uses straight-line transfer distance when routing finds no road", async (t) => {
    stubFetch(t, (url) => (url.includes("ourairports") ? { text: AIRPORTS_CSV } : { json: { code: "NoRoute" } }));
    const result = await buildFlightLegs(AMSTERDAM, BANGKOK, 1, fuel);
    // Amsterdam centre → Schiphol is ~10 km in a straight line
    assert.ok(result.legs[0].distanceKm > 5 && result.legs[0].distanceKm < 15, `got ${result.legs[0].distanceKm}`);
    assert.equal(result.originTransfer.source, "no-route");
  });

  it("falls back to a direct city-to-city flight when the airports can't be loaded", async (t) => {
    stubServices(t, { airportsStatus: 500 });
    const result = await buildFlightLegs(AMSTERDAM, BANGKOK, 2, fuel);
    assert.deepEqual(result.legs.map((l) => l.mode), ["Flight"]);
    assert.equal(result.airportLookupFailed, true);
    assert.equal(result.originAirport, null);
    assert.equal(result.originTransfer, null);
  });
});

describe("buildTripLegs", () => {
  const base = {
    origin: AMSTERDAM,
    destination: ROTTERDAM,
    straightLineKm: 57,
    travelers: 1,
    carFuelInfo: resolveCarFuelInfo("unknown"),
    tripMultiplier: 1,
  };
  const routed = { km: 78, carKm: 78, ferryKm: 0, shuttleKm: 0, source: "routed" };

  it("builds a car trip in auto mode for a short distance", async () => {
    const result = await buildTripLegs({ ...base, groundInfo: routed, modeOverride: "auto" });
    assert.equal(result.primaryMode, "car");
    assert.deepEqual(result.legs.map((l) => l.mode), ["Car"]);
    assert.equal(result.airportLookupFailed, false);
    assert.equal(result.originAirport, null);
  });

  it("builds a train trip at the international rate across a border", async () => {
    const result = await buildTripLegs({ ...base, destination: LONDON, groundInfo: { ...routed, km: 540, carKm: 540 }, modeOverride: "train" });
    assert.match(result.legs[0].detail, /international/);
  });

  it("builds a ferry trip from the straight-line distance", async () => {
    const result = await buildTripLegs({ ...base, groundInfo: routed, modeOverride: "ferry" });
    assert.equal(result.primaryMode, "ferry");
    assert.ok(Math.abs(result.legs[0].distanceKm - 57 * 1.15) < 1e-9);
  });

  it("builds a flight trip", async (t) => {
    stubServices(t, { routeKm: 15 });
    const result = await buildTripLegs({ ...base, destination: BANGKOK, groundInfo: { km: null }, modeOverride: "auto" });
    assert.equal(result.primaryMode, "flight");
    assert.equal(result.legs.length, 3);
    assert.equal(result.destinationAirport.code, "BKK");
  });

  it("doubles every leg for a round trip", async () => {
    const result = await buildTripLegs({ ...base, groundInfo: routed, modeOverride: "car", tripMultiplier: 2 });
    assert.equal(result.legs[0].distanceKm, 156);
  });

  it("rejects an unknown mode", async () => {
    await assert.rejects(buildTripLegs({ ...base, groundInfo: routed, modeOverride: "bike" }), RangeError);
  });
});

describe("validateTripInput", () => {
  const valid = { origin: AMSTERDAM, destination: ROTTERDAM, travelers: 2 };
  it("accepts a valid trip", () => {
    assert.equal(validateTripInput(valid), null);
  });
  it("requires an origin", () => {
    assert.match(validateTripInput({ ...valid, origin: null }), /pick an origin/);
  });
  it("requires a destination", () => {
    assert.match(validateTripInput({ ...valid, destination: undefined }), /pick a destination/);
  });
  it("requires a whole number of travelers of at least 1", () => {
    for (const travelers of [0, -1, 1.5, NaN]) {
      assert.match(validateTripInput({ ...valid, travelers }), /whole number of at least 1/);
    }
  });
  it("rejects two places that are effectively the same", () => {
    assert.match(validateTripInput({ ...valid, destination: { ...AMSTERDAM, lat: AMSTERDAM.lat + 0.001 } }), /too close together/);
  });
});

describe("calculateTrip", () => {
  it("calculates a short car trip end to end", async (t) => {
    stubServices(t, { routeKm: 78 });
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: ROTTERDAM, travelers: 2, carFuel: "diesel" });
    assert.equal(trip.primaryMode, "car");
    assert.equal(trip.tripMultiplier, 1);
    assert.ok(Math.abs(trip.totalKg - 0.224 * 78) < 1e-9);
    assert.equal(trip.perPersonKg, trip.totalKg / 2);
    assert.equal(trip.groundInfo.source, "routed");
    assert.equal(trip.isInternationalTrain, false);
    assert.equal(trip.warning, null);
    assert.equal(trip.alternative.mode, "train");
    assert.deepEqual(trip.shortTripLegs, []);
  });

  it("doubles everything for a round trip", async (t) => {
    stubServices(t, { routeKm: 78 });
    const oneWay = await calculateTrip({ origin: AMSTERDAM, destination: ROTTERDAM, travelers: 1, tripType: "oneway" });
    const round = await calculateTrip({ origin: AMSTERDAM, destination: ROTTERDAM, travelers: 1, tripType: "round" });
    assert.ok(Math.abs(round.totalKg - 2 * oneWay.totalKg) < 1e-9);
  });

  it("lists short-trip options for a very short trip", async (t) => {
    stubServices(t, { routeKm: 4 });
    const near = { ...AMSTERDAM, lat: AMSTERDAM.lat + 0.03 };
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: near, travelers: 1 });
    assert.deepEqual(trip.shortTripLegs.map((l) => l.mode), ["Walking / cycling", "Local train", "Bus"]);
  });

  it("flags a train trip that needs a sea crossing", async (t) => {
    stubServices(t, { routeKm: 900, ferrySteps: [{ distance: 100000, name: "Holyhead - Dublin" }] });
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: LONDON, travelers: 1, mode: "train" });
    assert.deepEqual(trip.legs.map((l) => l.mode), ["Train", "Ferry"]);
    assert.match(trip.warning.text, /sea crossing/);
  });

  it("explains an estimated distance when routing is down", async (t) => {
    stubServices(t, { routeStatus: 503 });
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: ROTTERDAM, travelers: 1 });
    assert.equal(trip.groundInfo.source, "estimated");
    assert.match(trip.warning.text, /estimated from straight-line/);
  });

  it("rejects invalid input instead of calculating garbage", async () => {
    await assert.rejects(calculateTrip({ origin: null, destination: ROTTERDAM, travelers: 1 }), TypeError);
    await assert.rejects(calculateTrip({ origin: AMSTERDAM, destination: ROTTERDAM, travelers: 0 }), RangeError);
    await assert.rejects(calculateTrip({ origin: AMSTERDAM, destination: ROTTERDAM, travelers: 1, tripType: "x" }), RangeError);
    await assert.rejects(calculateTrip({ origin: AMSTERDAM, destination: ROTTERDAM, travelers: 1, mode: "x" }), RangeError);
  });
});
