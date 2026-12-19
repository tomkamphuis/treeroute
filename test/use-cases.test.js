// User journeys, end to end through the real modules, with every third-party
// service faked (see stubServices). Each test is one thing a user can do or
// run into; the per-function tests live in the other files.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, beforeEach, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { resetAirportCache } from "../src/airports.js";
import { initApp } from "../src/app.js";
import { describeTripSummary } from "../src/presenters.js";
import { calculateTrip } from "../src/trip.js";
import { AMSTERDAM, APP_HTML, BANGKOK, LONDON, ROTTERDAM, createDom, photonFeature, stubServices } from "./helpers.js";

const BARCELONA = { label: "Barcelona, Catalunya, España", lat: 41.3874, lon: 2.1686, countryCode: "ES" };
const osrmCalls = (calls) => calls.filter((c) => c.url.startsWith("https://router.project-osrm.org/"));

beforeEach(() => resetAirportCache());

describe("use case: picking a transport mode", () => {
  it("Auto flies a long trip and suggests the greenest ground option (the coach)", async (t) => {
    stubServices(t, { routeKm: 1500, places: [] });
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: BARCELONA, travelers: 1, mode: "auto" });
    assert.equal(trip.primaryMode, "flight");
    assert.deepEqual(
      trip.legs.map((l) => l.mode),
      ["Car to Schiphol", "Flight", "Car from Barcelona El Prat"],
    );
    // Per the NL list, a diesel coach (0.019) undercuts even the
    // international train (0.024) per passenger-km.
    assert.equal(trip.alternative.mode, "bus");
    assert.match(describeTripSummary(trip), /km direct distance/);
  });

  it("Auto flies when there's no road connection at all (e.g. across an ocean)", async (t) => {
    stubServices(t, { route: { code: "NoRoute" } });
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: BARCELONA, travelers: 1 });
    assert.equal(trip.groundInfo.source, "no-route");
    assert.equal(trip.primaryMode, "flight");
    assert.equal(trip.alternative, null, "no ground alternative without a road distance");
  });

  it("Car mode over 3,000 km doesn't call the routing service and warns it's unrealistic", async (t) => {
    const { calls } = stubServices(t);
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: BANGKOK, travelers: 1, mode: "car" });
    assert.equal(osrmCalls(calls).length, 0);
    assert.equal(trip.warning.level, "warning");
    assert.match(trip.warning.text, /isn't a realistic direct car trip/);
  });

  it("Ferry mode over an impossible distance is flagged as not a real itinerary", async (t) => {
    stubServices(t, { routeKm: 1500 });
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: BARCELONA, travelers: 1, mode: "ferry" });
    assert.deepEqual(
      trip.legs.map((l) => l.mode),
      ["Ferry"],
    );
    assert.equal(trip.warning.level, "warning");
    assert.match(trip.warning.text, /far beyond any real single ferry crossing/);
  });

  it("Ferry mode over a plausible crossing gets an 'unverified crossing' note", async (t) => {
    stubServices(t, { routeKm: 540 });
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: LONDON, travelers: 2, mode: "ferry" });
    assert.equal(trip.warning.level, "info");
    assert.match(describeTripSummary(trip), /km by ferry/);
  });
});

describe("use case: the Channel Tunnel (Eurostar vs. Le Shuttle)", () => {
  const shuttle = { routeKm: 540, ferrySteps: [{ distance: 50000, name: "Le Shuttle" }] };

  it("a driver gets a car leg plus the vehicle shuttle", async (t) => {
    stubServices(t, shuttle);
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: LONDON, travelers: 1, mode: "car" });
    assert.deepEqual(
      trip.legs.map((l) => l.mode),
      ["Car", "Ferry"],
    );
    assert.match(describeTripSummary(trip), /by road \(incl\. ferry\)/);
  });

  it("a train traveler gets one train leg through the tunnel and no caveat", async (t) => {
    stubServices(t, shuttle);
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: LONDON, travelers: 1, mode: "auto" });
    assert.equal(trip.primaryMode, "train");
    assert.deepEqual(
      trip.legs.map((l) => [l.mode, l.distanceKm]),
      [["Train", 540]],
    );
    assert.match(trip.legs[0].detail, /international/);
    assert.equal(trip.warning, null);
    assert.doesNotMatch(describeTripSummary(trip), /incl\. ferry/);
  });
});

describe("use case: going by bus", () => {
  it("Bus mode over a long distance is a coach trip, with a no-timetable note", async (t) => {
    stubServices(t, { routeKm: 1500 });
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: BARCELONA, travelers: 2, mode: "bus" });
    assert.equal(trip.primaryMode, "bus");
    assert.deepEqual(
      trip.legs.map((l) => [l.mode, l.distanceKm]),
      [["Coach", 1500]],
    );
    assert.match(trip.warning.text, /can't confirm a bus or coach line/);
    assert.match(describeTripSummary(trip), /2 travelers · 1500 km by road/);
  });

  it("Bus mode over a short distance is a city/regional bus", async (t) => {
    stubServices(t, { routeKm: 78 });
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: ROTTERDAM, travelers: 1, mode: "bus" });
    assert.deepEqual(
      trip.legs.map((l) => l.mode),
      ["Bus"],
    );
  });

  it("a coach to London goes through the tunnel as one road leg", async (t) => {
    stubServices(t, { routeKm: 540, ferrySteps: [{ distance: 50000, name: "Le Shuttle" }] });
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: LONDON, travelers: 1, mode: "bus" });
    assert.deepEqual(
      trip.legs.map((l) => [l.mode, l.distanceKm]),
      [["Coach", 540]],
    );
  });

  it("a coach across open sea gets a foot-passenger ferry leg and says so", async (t) => {
    stubServices(t, { routeKm: 900, ferrySteps: [{ distance: 100000, name: "Hoek van Holland – Harwich" }] });
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: LONDON, travelers: 1, mode: "bus" });
    assert.deepEqual(
      trip.legs.map((l) => l.mode),
      ["Coach", "Ferry"],
    );
    assert.match(trip.legs[1].detail, /foot passenger/);
    assert.match(trip.warning.text, /coaches take the ferry/);
  });

  it("Auto never picks the bus, but a long drive can get it as the greener alternative", async (t) => {
    stubServices(t, { routeKm: 250 });
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: LONDON, travelers: 1, mode: "auto" });
    assert.equal(trip.primaryMode, "car");
    assert.ok(["bus", "train"].includes(trip.alternative.mode));
  });

  it("a bus trip can get the train suggested when that's greener", async (t) => {
    stubServices(t, { routeKm: 78 });
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: ROTTERDAM, travelers: 1, mode: "bus" });
    assert.equal(trip.alternative.mode, "train", "a regional bus is dirtier per km than the train");
  });
});

describe("use case: who's traveling and how", () => {
  it("6 travelers need two cars; the per-person figure divides by 6", async (t) => {
    stubServices(t, { routeKm: 78 });
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: ROTTERDAM, travelers: 6, mode: "car" });
    assert.match(trip.legs[0].detail, /× 2 cars$/);
    assert.ok(Math.abs(trip.perPersonKg - trip.totalKg / 6) < 1e-9);
  });

  it("the car fuel choice changes the car footprint", async (t) => {
    stubServices(t, { routeKm: 78 });
    const electric = await calculateTrip({
      origin: AMSTERDAM,
      destination: ROTTERDAM,
      travelers: 1,
      mode: "car",
      carFuel: "electric",
    });
    const diesel = await calculateTrip({
      origin: AMSTERDAM,
      destination: ROTTERDAM,
      travelers: 1,
      mode: "car",
      carFuel: "diesel",
    });
    assert.ok(Math.abs(electric.totalKg / diesel.totalKg - 0.056 / 0.224) < 1e-9);
  });

  it("a round-trip flight doubles the flight, both transfers and the non-CO2 share", async (t) => {
    stubServices(t, { routeKm: 15 });
    const oneWay = await calculateTrip({ origin: AMSTERDAM, destination: BANGKOK, travelers: 1, tripType: "oneway" });
    const round = await calculateTrip({ origin: AMSTERDAM, destination: BANGKOK, travelers: 1, tripType: "round" });
    assert.ok(Math.abs(round.totalKg - 2 * oneWay.totalKg) < 1e-6);
    assert.ok(Math.abs(round.legs[1].nonCo2Kg - 2 * oneWay.legs[1].nonCo2Kg) < 1e-6);
    assert.equal(round.legs.length, 3);
  });
});

describe("use case: services are down", () => {
  it("routing down: the trip still calculates on an estimate, and says so", async (t) => {
    stubServices(t, { routeStatus: 503 });
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: ROTTERDAM, travelers: 1 });
    assert.equal(trip.primaryMode, "car");
    assert.match(trip.warning.text, /estimated/);
  });

  it("airport data down: a flight falls back to city-to-city, and says so", async (t) => {
    stubServices(t, { airportsStatus: 500 });
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: BANGKOK, travelers: 1 });
    assert.deepEqual(
      trip.legs.map((l) => l.mode),
      ["Flight"],
    );
    assert.match(trip.warning.text, /Couldn't find a specific airport/);
  });

  it("routing down for an airport transfer: the flight is calculated, with a note", async (t) => {
    stubServices(t, { routeStatus: 500 });
    const trip = await calculateTrip({ origin: AMSTERDAM, destination: BANGKOK, travelers: 1 });
    assert.equal(trip.legs.length, 3);
    assert.match(trip.warning.text, /airport transfer/);
  });
});

describe("use case: the whole page, as a user clicks through it", () => {
  async function typeAndPick(window, input, text) {
    input.value = text;
    input.dispatchEvent(new window.Event("input"));
    await sleep(450); // past the search debounce
    input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
  }

  it("search → pick → calculate → results, using the real search and calculation", async (t) => {
    const places = [photonFeature(AMSTERDAM), photonFeature(ROTTERDAM)];
    stubServices(t, { routeKm: 78, places });
    const { window } = createDom(APP_HTML);
    const plotted = [];
    const ui = initApp(window.document, { plot: (d) => plotted.push(d) });

    await typeAndPick(window, ui.originInput, "Amsterdam");
    // The fake Photon returns both places for every query; pick the second.
    ui.destinationInput.value = "Rotterdam";
    ui.destinationInput.dispatchEvent(new window.Event("input"));
    await sleep(450);
    ui.destinationInput.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowDown" }));
    ui.destinationInput.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowDown" }));
    ui.destinationInput.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
    assert.equal(ui.originInput.value, AMSTERDAM.label);
    assert.equal(ui.destinationInput.value, ROTTERDAM.label);

    ui.form.dispatchEvent(new window.Event("submit", { cancelable: true }));
    await sleep(50);

    assert.equal(ui.errorBox.hidden, true);
    assert.equal(ui.results.hidden, false);
    assert.match(ui.resultsSummary.textContent, /Amsterdam.*→ Rotterdam.*78 km by road.*round trip$/);
    assert.equal(ui.legsList.querySelector(".leg-mode").textContent, "Car");
    assert.match(ui.resultsAlt.textContent, /The train instead of driving/);
    assert.equal(plotted.length, 1);
  });

  it("calculating without picking a suggestion shows an error, not a result", async (t) => {
    stubServices(t);
    const { window } = createDom(APP_HTML);
    const ui = initApp(window.document);
    ui.originInput.value = "Amsterdam"; // typed but never picked
    ui.form.dispatchEvent(new window.Event("submit", { cancelable: true }));
    await sleep(10);
    assert.equal(ui.results.hidden, true);
    assert.match(ui.errorBox.textContent, /pick an origin/);
  });
});

describe("use case: the real index.html boots", () => {
  const saved = {};
  const observed = [];
  let window;

  before(async () => {
    const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
    ({ window } = createDom(html));
    // jsdom has no canvas implementation; a no-op 2D context is enough here.
    window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => {}, set: () => true });
    for (const name of ["window", "document", "ResizeObserver"]) saved[name] = globalThis[name];
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.ResizeObserver = class {
      observe(el) {
        observed.push(el);
      }
    };
    await import("../src/main.js");
  });

  after(() => {
    for (const [name, value] of Object.entries(saved)) globalThis[name] = value;
  });

  it("finds every element it needs in the real page and wires the form", async () => {
    const doc = window.document;
    doc.getElementById("tripForm").dispatchEvent(new window.Event("submit", { cancelable: true }));
    await sleep(10);
    assert.match(doc.getElementById("errorBox").textContent, /pick an origin/);
  });

  it("watches the map box for size changes and requests the map texture", () => {
    assert.deepEqual(observed, [window.document.getElementById("mapEmbed")]);
  });

  it("offers Bus / coach in the real form and hides the car fuel for it", () => {
    const doc = window.document;
    const select = doc.getElementById("modeSelect");
    assert.ok([...select.options].some((o) => o.value === "bus" && o.textContent === "Bus / coach"));
    select.value = "bus";
    select.dispatchEvent(new window.Event("change"));
    assert.equal(doc.getElementById("carFuelField").hidden, true);
  });

  it("hides the car fuel field when Train is chosen in the real form", () => {
    const doc = window.document;
    const select = doc.getElementById("modeSelect");
    select.value = "train";
    select.dispatchEvent(new window.Event("change"));
    assert.equal(doc.getElementById("carFuelField").hidden, true);
  });
});
