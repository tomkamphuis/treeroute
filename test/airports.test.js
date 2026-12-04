import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  AIRPORTS_CSV_URL,
  fetchScheduledAirports,
  findNearestAirport,
  loadScheduledAirports,
  nearestAirport,
  parseAirportsCsv,
  parseCsvLine,
  resetAirportCache,
} from "../src/airports.js";
import { stubFetch } from "./helpers.js";

const HEADER = '"id","ident","type","name","latitude_deg","longitude_deg","scheduled_service","iata_code"';
const CSV = [
  HEADER,
  '1,"EHAM","large_airport","Amsterdam Airport Schiphol",52.308601,4.76389,"yes","AMS"',
  '2,"EHTW","medium_airport","Twente Airport",52.27,6.87,"yes",""',
  '3,"EHSA","small_airport","Vliegveld Salland",52.43,6.48,"no",""',
  '4,"EHXX","heliport","Some Heliport",52.0,5.0,"yes",""',
  '5,"BAD","large_airport","Broken coords",,4.7,"yes","BAD"',
  "",
].join("\n");

beforeEach(() => resetAirportCache());

describe("parseCsvLine", () => {
  it("splits plain fields", () => {
    assert.deepEqual(parseCsvLine("a,b,c"), ["a", "b", "c"]);
  });
  it("keeps commas inside quotes", () => {
    assert.deepEqual(parseCsvLine('1,"Paris, Orly",x'), ["1", "Paris, Orly", "x"]);
  });
  it('unescapes "" inside quotes', () => {
    assert.deepEqual(parseCsvLine('"say ""hi""",2'), ['say "hi"', "2"]);
  });
  it("keeps empty fields", () => {
    assert.deepEqual(parseCsvLine(",a,,"), ["", "a", "", ""]);
  });
  it("returns one empty field for an empty line", () => {
    assert.deepEqual(parseCsvLine(""), [""]);
  });
});

describe("parseAirportsCsv", () => {
  it("keeps only real airports with scheduled service and valid coordinates", () => {
    assert.deepEqual(parseAirportsCsv(CSV), [
      { name: "Amsterdam Airport Schiphol", lat: 52.308601, lon: 4.76389, code: "AMS" },
      { name: "Twente Airport", lat: 52.27, lon: 6.87, code: null },
    ]);
  });
  it("handles Windows line endings", () => {
    assert.equal(parseAirportsCsv(CSV.replaceAll("\n", "\r\n")).length, 2);
  });
  it("returns [] for a header-only file", () => {
    assert.deepEqual(parseAirportsCsv(HEADER), []);
  });
  it("throws when a required column is missing (dataset format changed)", () => {
    assert.throws(() => parseAirportsCsv('"id","name"\n1,"X"'), /missing column\(s\): type, latitude_deg/);
  });
});

describe("nearestAirport", () => {
  const airports = parseAirportsCsv(CSV);
  it("picks the closest airport", () => {
    assert.equal(nearestAirport(52.36, 6.59, airports).name, "Twente Airport"); // Wierden
    assert.equal(nearestAirport(52.37, 4.89, airports).name, "Amsterdam Airport Schiphol");
  });
  it("returns null for an empty list", () => {
    assert.equal(nearestAirport(0, 0, []), null);
  });
});

describe("fetchScheduledAirports", () => {
  it("downloads and parses the dataset", async (t) => {
    const { calls } = stubFetch(t, () => ({ text: CSV }));
    assert.equal((await fetchScheduledAirports()).length, 2);
    assert.equal(calls[0].url, AIRPORTS_CSV_URL);
  });
  it("rejects on an HTTP error", async (t) => {
    stubFetch(t, () => ({ status: 404, text: "" }));
    await assert.rejects(fetchScheduledAirports(), { name: "HttpError", status: 404 });
  });
});

describe("loadScheduledAirports", () => {
  it("downloads the dataset only once per session", async (t) => {
    const { calls } = stubFetch(t, () => ({ text: CSV }));
    const [a, b] = await Promise.all([loadScheduledAirports(), loadScheduledAirports()]);
    await loadScheduledAirports();
    assert.equal(a, b);
    assert.equal(calls.length, 1);
  });
  it("doesn't cache a failure, so the next call retries", async (t) => {
    let attempt = 0;
    stubFetch(t, () => (++attempt === 1 ? { status: 500, text: "" } : { text: CSV }));
    await assert.rejects(loadScheduledAirports());
    assert.equal((await loadScheduledAirports()).length, 2);
    assert.equal(attempt, 2);
  });
});

describe("resetAirportCache", () => {
  it("forces the next load to download again", async (t) => {
    const { calls } = stubFetch(t, () => ({ text: CSV }));
    await loadScheduledAirports();
    resetAirportCache();
    await loadScheduledAirports();
    assert.equal(calls.length, 2);
  });
});

describe("findNearestAirport", () => {
  it("returns the nearest scheduled airport", async (t) => {
    stubFetch(t, () => ({ text: CSV }));
    assert.equal((await findNearestAirport(52.36, 6.59)).name, "Twente Airport");
  });
  it("returns null when the dataset can't be loaded", async (t) => {
    stubFetch(t, () => {
      throw new TypeError("fetch failed");
    });
    assert.equal(await findNearestAirport(52.36, 6.59), null);
  });
});
