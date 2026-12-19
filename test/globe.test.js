import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GLOBE_COLORS, buildGlobeData } from "../src/globe.js";
import { AMSTERDAM, BANGKOK, ROTTERDAM } from "./helpers.js";

const SCHIPHOL = { name: "Schiphol", lat: 52.31, lon: 4.76 };
const SUVARNABHUMI = { name: "Suvarnabhumi", lat: 13.69, lon: 100.75 };

describe("buildGlobeData", () => {
  it("draws one arc in the mode's colour for a ground trip", () => {
    const data = buildGlobeData(AMSTERDAM, ROTTERDAM, "train", null, null);
    assert.deepEqual(data.points, [
      { lat: AMSTERDAM.lat, lng: AMSTERDAM.lon, color: GLOBE_COLORS.origin, label: AMSTERDAM.label },
      { lat: ROTTERDAM.lat, lng: ROTTERDAM.lon, color: GLOBE_COLORS.destination, label: ROTTERDAM.label },
    ]);
    assert.deepEqual(data.arcs, [
      {
        startLat: AMSTERDAM.lat,
        startLng: AMSTERDAM.lon,
        endLat: ROTTERDAM.lat,
        endLng: ROTTERDAM.lon,
        color: GLOBE_COLORS.modeArcs.train,
      },
    ]);
  });

  it("draws a bus trip in its own colour", () => {
    assert.equal(buildGlobeData(AMSTERDAM, ROTTERDAM, "bus").arcs[0].color, GLOBE_COLORS.modeArcs.bus);
  });

  it("uses the generic ground colour for a mode without its own", () => {
    assert.equal(buildGlobeData(AMSTERDAM, ROTTERDAM, "hovercraft").arcs[0].color, GLOBE_COLORS.groundArc);
  });

  it("routes a flight via both airports with three arcs", () => {
    const data = buildGlobeData(AMSTERDAM, BANGKOK, "flight", SCHIPHOL, SUVARNABHUMI);
    assert.deepEqual(
      data.points.map((p) => p.label),
      [AMSTERDAM.label, "Schiphol", "Suvarnabhumi", BANGKOK.label],
    );
    assert.deepEqual(
      data.arcs.map((a) => a.color),
      [GLOBE_COLORS.groundArc, GLOBE_COLORS.flightArc, GLOBE_COLORS.groundArc],
    );
    assert.equal(data.arcs[1].startLat, SCHIPHOL.lat);
    assert.equal(data.arcs[1].endLng, SUVARNABHUMI.lon);
  });

  it("draws a single arc for a flight whose airports weren't found", () => {
    const data = buildGlobeData(AMSTERDAM, BANGKOK, "flight", null, null);
    assert.equal(data.points.length, 2);
    assert.equal(data.arcs.length, 1);
  });

  it("throws without an origin or destination", () => {
    assert.throws(() => buildGlobeData(null, BANGKOK, "car"), TypeError);
  });
});
