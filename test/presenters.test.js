import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MODE_LABELS,
  describeAlternative,
  describeDistance,
  describeMap,
  describeResultForScreenReader,
  describeTripSummary,
  legsIncludeCar,
  modeMayUseCar,
} from "../src/presenters.js";
import { AMSTERDAM, BANGKOK, LONDON } from "./helpers.js";

const routed = (km, ferryKm = 0) => ({ km, ferryKm });

describe("describeDistance — bus", () => {
  it("shows the road distance", () => {
    assert.equal(
      describeDistance({ primaryMode: "bus", groundInfo: routed(512.4), straightLineKm: 430 }),
      "512 km by road (430 km direct)",
    );
  });
  it("notes a sea ferry, which is its own leg", () => {
    assert.match(
      describeDistance({ primaryMode: "bus", groundInfo: routed(900, 100), straightLineKm: 700 }),
      /by road \(incl\. ferry\)/,
    );
  });
  it("doesn't note the tunnel shuttle, which is costed as road", () => {
    assert.doesNotMatch(
      describeDistance({
        primaryMode: "bus",
        groundInfo: { ...routed(540, 50), shuttleKm: 50 },
        straightLineKm: 358,
      }),
      /incl\. ferry/,
    );
  });
});

describe("describeAlternative — bus", () => {
  it("suggests the bus in plain words", () => {
    assert.equal(
      describeAlternative({ mode: "bus", totalKg: 20, savingsPct: 0.8 }, "car", 100),
      "💡 The bus instead of driving would cut this trip's footprint by about 80% (20 kg CO2e instead of 100 kg CO2e).",
    );
  });
});

describe("describeDistance", () => {
  it("shows the direct distance for a flight", () => {
    assert.equal(
      describeDistance({ primaryMode: "flight", groundInfo: routed(null), straightLineKm: 9171.4 }),
      "9171 km direct distance",
    );
  });
  it("shows the ferry distance with its detour for a ferry", () => {
    assert.equal(
      describeDistance({ primaryMode: "ferry", groundInfo: routed(null), straightLineKm: 100 }),
      "115 km by ferry (100 km direct)",
    );
  });
  it("shows road and direct distance for a car", () => {
    assert.equal(
      describeDistance({ primaryMode: "car", groundInfo: routed(78.4), straightLineKm: 57.2 }),
      "78 km by road (57 km direct)",
    );
  });
  it('adds "(incl. ferry)" for a car route with a ferry', () => {
    assert.match(
      describeDistance({ primaryMode: "car", groundInfo: routed(540, 50), straightLineKm: 358 }),
      /by road \(incl\. ferry\)/,
    );
  });
  it('never adds "(incl. ferry)" for a train', () => {
    assert.doesNotMatch(
      describeDistance({ primaryMode: "train", groundInfo: routed(540, 50), straightLineKm: 358 }),
      /incl\. ferry/,
    );
  });
  it("falls back to straight-line distance without a road distance", () => {
    assert.equal(
      describeDistance({ primaryMode: "car", groundInfo: routed(null), straightLineKm: 40 }),
      "40 km by road (40 km direct)",
    );
  });
});

describe("describeTripSummary", () => {
  const trip = {
    origin: AMSTERDAM,
    destination: LONDON,
    travelers: 1,
    primaryMode: "flight",
    groundInfo: routed(null),
    straightLineKm: 358,
    tripMultiplier: 1,
  };
  it("joins route, travelers, distance and trip type", () => {
    assert.equal(
      describeTripSummary(trip),
      "Amsterdam, Noord-Holland, Nederland → London, England, United Kingdom · 1 traveler · 358 km direct distance · one-way",
    );
  });
  it("says round trip and pluralises travelers", () => {
    assert.match(describeTripSummary({ ...trip, travelers: 4, tripMultiplier: 2 }), /· 4 travelers · .* · round trip$/);
  });
});

describe("describeMap", () => {
  const trip = {
    origin: AMSTERDAM,
    destination: BANGKOK,
    primaryMode: "car",
    originAirport: null,
    destinationAirport: null,
  };
  it("names both places", () => {
    assert.equal(describeMap(trip), `Map of the route from ${AMSTERDAM.label} to ${BANGKOK.label}`);
  });
  it("adds the airports for a flight", () => {
    const flight = {
      ...trip,
      primaryMode: "flight",
      originAirport: { name: "Schiphol" },
      destinationAirport: { name: "Suvarnabhumi" },
    };
    assert.match(describeMap(flight), /Bangkok, Thailand, flying from Schiphol to Suvarnabhumi$/);
  });
  it("leaves the airports out of a flight whose airports weren't found", () => {
    assert.doesNotMatch(describeMap({ ...trip, primaryMode: "flight" }), /flying/);
  });
});

describe("describeResultForScreenReader", () => {
  it("leads with the totals, then the trip summary", () => {
    const trip = {
      origin: AMSTERDAM,
      destination: LONDON,
      travelers: 2,
      primaryMode: "flight",
      groundInfo: routed(null),
      straightLineKm: 358,
      tripMultiplier: 1,
      totalKg: 200,
      perPersonKg: 100,
    };
    assert.equal(
      describeResultForScreenReader(trip),
      `Result: 200 kg CO2e in total, 100 kg CO2e per person. ${describeTripSummary(trip)}.`,
    );
  });
});

describe("describeAlternative", () => {
  it("describes the saving", () => {
    assert.equal(
      describeAlternative({ mode: "train", totalKg: 3, savingsPct: 0.842 }, "car", 19),
      "💡 The train instead of driving would cut this trip's footprint by about 84% (3 kg CO2e instead of 19 kg CO2e).",
    );
  });
  it("uses every mode's label", () => {
    for (const mode of Object.keys(MODE_LABELS)) {
      assert.match(
        describeAlternative({ mode: "train", totalKg: 1, savingsPct: 0.5 }, mode, 2),
        new RegExp(MODE_LABELS[mode].toLowerCase()),
      );
    }
  });
  it("returns null when there is no alternative", () => {
    assert.equal(describeAlternative(null, "car", 19), null);
  });
});

describe("legsIncludeCar", () => {
  it("is true for car and airport-transfer legs", () => {
    assert.equal(legsIncludeCar([{ mode: "Car" }]), true);
    assert.equal(legsIncludeCar([{ mode: "Flight" }, { mode: "Car from Heathrow" }]), true);
  });
  it("is false without a car leg", () => {
    assert.equal(legsIncludeCar([{ mode: "Train" }, { mode: "Ferry" }]), false);
    assert.equal(legsIncludeCar([]), false);
  });
});

describe("modeMayUseCar", () => {
  it("is false for train, bus and ferry", () => {
    assert.equal(modeMayUseCar("train"), false);
    assert.equal(modeMayUseCar("bus"), false);
    assert.equal(modeMayUseCar("ferry"), false);
  });
  it("is true for modes that can involve a car", () => {
    for (const mode of ["auto", "car", "flight"]) assert.equal(modeMayUseCar(mode), true);
  });
});
