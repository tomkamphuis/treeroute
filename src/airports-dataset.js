// ---- Airport dataset build (OurAirports → data/airports.json) ---------------
// Not loaded by the app. scripts/build-airports.mjs uses this to turn the
// full OurAirports CSV (~13 MB, ~80,000 rows) into the small file the app
// does load: only airports with real scheduled commercial service, ~4,000
// rows, ~200 KB. Earlier attempts queried OSM directly, but that surfaced
// glider strips, military airbases and private airfields with no actual
// flights (e.g. "Vliegveld Salland" near Wierden); OurAirports' explicit
// scheduled_service flag is the one reliable signal for "you can actually
// fly from here".
import { fetchWithTimeout } from "./http.js";

/** @typedef {import("./types.js").Airport} Airport */

export const AIRPORTS_CSV_URL = "https://davidmegginson.github.io/ourairports-data/airports.csv";
// Covers the whole ~13 MB download, not just the response headers.
export const AIRPORTS_CSV_TIMEOUT_MS = 60000;
export const REAL_AIRPORT_TYPES = new Set(["large_airport", "medium_airport", "small_airport"]);
const REQUIRED_COLUMNS = ["type", "name", "latitude_deg", "longitude_deg", "scheduled_service", "iata_code"];
// ~11 m: far finer than anything a nearest-airport lookup can notice.
export const COORDINATE_DECIMALS = 4;
// A sanity floor for a weekly refresh: an upstream glitch (truncated file,
// changed flag values) must fail the build, not ship an empty airport list.
export const MIN_EXPECTED_AIRPORTS = 1000;

// Minimal CSV line parser: handles quoted fields, commas inside quotes, and
// "" as an escaped quote — the dataset mixes quoted strings and bare numbers.
/**
 * @param {string} line
 * @returns {string[]}
 */
export function parseCsvLine(line) {
  const fields = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      fields.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

// Parses the OurAirports CSV, keeping only real airports with scheduled
// service and valid coordinates. Throws if the header is missing a column we
// depend on (the dataset's format changed).
/**
 * @param {string} text
 * @returns {Airport[]}
 */
export function parseAirportsCsv(text) {
  const lines = text.split(/\r?\n/);
  const col = Object.fromEntries(parseCsvLine(lines[0]).map((header, i) => [header, i]));
  const missing = REQUIRED_COLUMNS.filter((name) => !(name in col));
  if (missing.length) throw new Error(`airports dataset is missing column(s): ${missing.join(", ")}`);

  const airports = [];
  for (const line of lines.slice(1)) {
    if (!line) continue;
    const fields = parseCsvLine(line);
    if (fields[col.scheduled_service] !== "yes" || !REAL_AIRPORT_TYPES.has(fields[col.type])) continue;
    const lat = parseFloat(fields[col.latitude_deg]);
    const lon = parseFloat(fields[col.longitude_deg]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    airports.push({ name: fields[col.name], lat, lon, code: fields[col.iata_code] || null });
  }
  return airports;
}

/** @returns {Promise<Airport[]>} */
export async function fetchOurAirports() {
  const text = await fetchWithTimeout(AIRPORTS_CSV_URL, { timeoutMs: AIRPORTS_CSV_TIMEOUT_MS, as: "text" });
  return parseAirportsCsv(text);
}

const round = (/** @type {number} */ value) => Number(value.toFixed(COORDINATE_DECIMALS));

/** @param {string} a @param {string} b */
const compareStrings = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// By IATA code with code-less airports last, then name. Plain code-unit
// comparison rather than localeCompare, so the order (and so the file)
// is the same on every machine.
/** @typedef {[string, string | null, number, number]} Row */
/** @param {Row} a @param {Row} b */
function compareRows(a, b) {
  if (a[1] !== b[1]) {
    if (a[1] == null) return 1;
    if (b[1] == null) return -1;
    return compareStrings(a[1], b[1]);
  }
  return compareStrings(a[0], b[0]);
}

// The data/airports.json text: compact [name, code, lat, lon] rows, sorted
// and one per line so a weekly refresh produces a readable, minimal diff
// (and no diff at all when nothing changed). Throws below
// MIN_EXPECTED_AIRPORTS.
/**
 * @param {Airport[]} airports
 * @returns {string}
 */
export function serializeAirports(airports) {
  if (airports.length < MIN_EXPECTED_AIRPORTS) {
    throw new Error(
      `only ${airports.length} airports with scheduled service; expected at least ${MIN_EXPECTED_AIRPORTS}`,
    );
  }
  const rows = airports.map((a) => /** @type {Row} */ ([a.name, a.code, round(a.lat), round(a.lon)])).sort(compareRows);
  const body = rows.map((row) => `    ${JSON.stringify(row)}`).join(",\n");
  return `{
  "source": "OurAirports (https://ourairports.com/data/), public domain. Scheduled-service airports only; rebuilt by scripts/build-airports.mjs.",
  "columns": ["name", "iata", "lat", "lon"],
  "airports": [
${body}
  ]
}
`;
}
