import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  GEOCODE_FETCH_LIMIT,
  GEOCODE_MAX_SUGGESTIONS,
  buildPlaceSearchUrl,
  formatPlaceLabel,
  parsePhotonResponse,
  searchPlaces,
} from "../src/places.js";
import { stubFetch } from "./helpers.js";

const feature = (props, coordinates = [4.89, 52.37]) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates },
  properties: props,
});

describe("buildPlaceSearchUrl", () => {
  it("asks Photon for extra results, filtered to cities, towns and villages", () => {
    const url = new URL(buildPlaceSearchUrl("Den Haag"));
    assert.equal(url.origin + url.pathname, "https://photon.komoot.io/api/");
    assert.equal(url.searchParams.get("q"), "Den Haag");
    assert.equal(url.searchParams.get("limit"), String(GEOCODE_FETCH_LIMIT));
    assert.deepEqual(url.searchParams.getAll("osm_tag"), ["place:city", "place:town", "place:village"]);
  });
  it("encodes characters that would break the query string", () => {
    const url = new URL(buildPlaceSearchUrl("A&B=c#d"));
    assert.equal(url.searchParams.get("q"), "A&B=c#d");
  });
});

describe("formatPlaceLabel", () => {
  it("joins name, region and country", () => {
    assert.equal(
      formatPlaceLabel({ name: "Berlin", state: "New Hampshire", country: "United States" }),
      "Berlin, New Hampshire, United States",
    );
  });
  it("skips missing parts", () => {
    assert.equal(formatPlaceLabel({ name: "Berlin", country: "Deutschland" }), "Berlin, Deutschland");
  });
  it("doesn't repeat a part (city-states like Singapore)", () => {
    assert.equal(formatPlaceLabel({ name: "Singapore", country: "Singapore" }), "Singapore");
  });
  it("falls back through city/town/village when there's no name", () => {
    assert.equal(formatPlaceLabel({ town: "Wierden", country: "Nederland" }), "Wierden, Nederland");
    assert.equal(formatPlaceLabel({ village: "Dwingeloo" }), "Dwingeloo");
  });
  it('returns "Unknown place" when there is nothing to show', () => {
    assert.equal(formatPlaceLabel({}), "Unknown place");
  });
});

describe("parsePhotonResponse", () => {
  it("maps features to places with an upper-case country code", () => {
    const places = parsePhotonResponse({
      features: [feature({ name: "Amsterdam", state: "Noord-Holland", country: "Nederland", countrycode: "nl" })],
    });
    assert.deepEqual(places, [
      {
        label: "Amsterdam, Noord-Holland, Nederland",
        lat: 52.37,
        lon: 4.89,
        countryCode: "NL",
        countryName: "Nederland",
      },
    ]);
  });

  it("drops later features with a label it has already seen", () => {
    const props = { name: "Wierden", state: "Overijssel", country: "Nederland" };
    const places = parsePhotonResponse({ features: [feature(props, [6.59, 52.36]), feature(props, [6.6, 52.35])] });
    assert.equal(places.length, 1);
    assert.equal(places[0].lon, 6.59);
  });

  it("caps the list at the maximum number of suggestions", () => {
    const features = Array.from({ length: GEOCODE_FETCH_LIMIT }, (_, i) => feature({ name: `Town ${i}` }));
    assert.equal(parsePhotonResponse({ features }).length, GEOCODE_MAX_SUGGESTIONS);
  });

  it("skips features without point coordinates", () => {
    const places = parsePhotonResponse({
      features: [{ properties: { name: "A" } }, { geometry: {} }, null, feature({ name: "B" })],
    });
    assert.deepEqual(
      places.map((p) => p.label),
      ["B"],
    );
  });

  it("uses nulls for a missing country", () => {
    const [place] = parsePhotonResponse({ features: [{ geometry: { coordinates: [1, 2] } }] });
    assert.equal(place.countryCode, null);
    assert.equal(place.countryName, null);
    assert.equal(place.label, "Unknown place");
  });

  it("returns [] for an empty or malformed response", () => {
    for (const data of [{}, { features: [] }, null, undefined]) assert.deepEqual(parsePhotonResponse(data), []);
  });
});

describe("searchPlaces", () => {
  it("fetches and parses Photon results", async (t) => {
    const { calls } = stubFetch(t, () => ({ json: { features: [feature({ name: "Delft", country: "Nederland" })] } }));
    const places = await searchPlaces("Delft");
    assert.deepEqual(
      places.map((p) => p.label),
      ["Delft, Nederland"],
    );
    assert.match(calls[0].url, /q=Delft/);
    assert.deepEqual(calls[0].init.headers, { Accept: "application/json" });
  });

  it("returns [] on an HTTP error", async (t) => {
    stubFetch(t, () => ({ status: 403, json: {} }));
    assert.deepEqual(await searchPlaces("Delft"), []);
  });

  it("returns [] on a network error", async (t) => {
    stubFetch(t, () => {
      throw new TypeError("fetch failed");
    });
    assert.deepEqual(await searchPlaces("Delft"), []);
  });

  it("returns [] on an invalid JSON body", async (t) => {
    stubFetch(t, () => ({ json: new SyntaxError("bad json") }));
    assert.deepEqual(await searchPlaces("Delft"), []);
  });
});
