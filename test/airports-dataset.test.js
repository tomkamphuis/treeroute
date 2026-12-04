import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AIRPORTS_CSV_URL,
  MIN_EXPECTED_AIRPORTS,
  fetchOurAirports,
  parseAirportsCsv,
  parseCsvLine,
  serializeAirports,
} from "../src/airports-dataset.js";
import { parseAirportsJson } from "../src/airports.js";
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

describe("fetchOurAirports", () => {
  it("downloads and parses the OurAirports CSV", async (t) => {
    const { calls } = stubFetch(t, () => ({ text: CSV }));
    assert.equal((await fetchOurAirports()).length, 2);
    assert.equal(calls[0].url, AIRPORTS_CSV_URL);
  });
  it("rejects on an HTTP error", async (t) => {
    stubFetch(t, () => ({ status: 404, text: "" }));
    await assert.rejects(fetchOurAirports(), { name: "HttpError", status: 404 });
  });
});

describe("serializeAirports", () => {
  const many = (count) =>
    Array.from({ length: count }, (_, i) => ({ name: `Airport ${i}`, code: null, lat: i / 100, lon: -i / 100 }));

  it("writes JSON the app's parser reads back, coordinates rounded to 4 decimals", () => {
    const airports = [{ name: "Schiphol", code: "AMS", lat: 52.308601, lon: 4.76389 }, ...many(MIN_EXPECTED_AIRPORTS)];
    const parsed = parseAirportsJson(JSON.parse(serializeAirports(airports)));
    assert.equal(parsed.length, airports.length);
    assert.deepEqual(
      parsed.find((a) => a.code === "AMS"),
      { name: "Schiphol", code: "AMS", lat: 52.3086, lon: 4.7639 },
    );
  });
  it("is stable: same airports in any order give byte-identical output", () => {
    const airports = many(MIN_EXPECTED_AIRPORTS);
    assert.equal(serializeAirports(airports), serializeAirports([...airports].reverse()));
  });
  it("sorts by IATA code then name, airports without a code last, one per line", () => {
    const text = serializeAirports([
      ...many(MIN_EXPECTED_AIRPORTS),
      { name: "Heathrow", code: "LHR", lat: 51.47, lon: -0.45 },
      { name: "Schiphol", code: "AMS", lat: 52.31, lon: 4.76 },
      { name: "Aalborg", code: "AAL", lat: 57.09, lon: 9.85 },
      { name: "Twin airport", code: "AAL", lat: 1, lon: 1 },
    ]);
    const lines = text.split("\n").filter((line) => line.startsWith("    ["));
    assert.equal(lines.length, MIN_EXPECTED_AIRPORTS + 4);
    assert.match(lines[0], /"Aalborg","AAL"/);
    assert.match(lines[1], /"Twin airport","AAL"/);
    assert.match(lines[2], /"AMS"/);
    assert.match(lines[3], /"LHR"/);
    assert.match(lines.at(-1), /null/);
  });
  it("refuses a suspiciously small dataset instead of shipping it", () => {
    assert.throws(() => serializeAirports(many(MIN_EXPECTED_AIRPORTS - 1)), /expected at least/);
  });
});
