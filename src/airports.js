// ---- Nearest-airport lookup (OurAirports open dataset) ---------------------
// Finds the nearest airport with REAL scheduled commercial service to any
// given point — no built-in city→airport table. Earlier attempts queried
// OSM directly, but both surfaced glider strips, military airbases and
// private airfields with no actual flights (e.g. "Vliegveld Salland" near
// Wierden). OurAirports publishes an open, regularly-updated dataset with an
// explicit scheduled_service flag, which is the one reliable signal for "you
// can actually fly from here" — so this fetches that dataset once per
// session and filters strictly on it.
import { haversineKm } from "./geo.js";
import { fetchWithTimeout } from "./http.js";

export const AIRPORTS_CSV_URL = "https://davidmegginson.github.io/ourairports-data/airports.csv";
// Covers the whole ~13 MB download, not just the response headers.
export const AIRPORTS_FETCH_TIMEOUT_MS = 30000;
export const REAL_AIRPORT_TYPES = new Set(["large_airport", "medium_airport", "small_airport"]);
const REQUIRED_COLUMNS = ["type", "name", "latitude_deg", "longitude_deg", "scheduled_service", "iata_code"];

// Minimal CSV line parser: handles quoted fields, commas inside quotes, and
// "" as an escaped quote — the dataset mixes quoted strings and bare numbers.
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

// Parses the OurAirports CSV into [{ name, lat, lon, code }], keeping only
// real airports with scheduled service and valid coordinates. Throws if the
// header is missing a column we depend on (the dataset's format changed).
/** @typedef {import("./types.js").Airport} Airport */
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
export async function fetchScheduledAirports() {
  const text = await fetchWithTimeout(AIRPORTS_CSV_URL, { timeoutMs: AIRPORTS_FETCH_TIMEOUT_MS, as: "text" });
  return parseAirportsCsv(text);
}

/** @type {Promise<Airport[]> | null} */
let scheduledAirportsPromise = null;

// Cached for the session — a ~13 MB dataset, not something to re-fetch on
// every calculation. A failed load isn't cached, so the next calculation
// retries.
export function loadScheduledAirports() {
  if (!scheduledAirportsPromise) {
    scheduledAirportsPromise = fetchScheduledAirports().catch((err) => {
      scheduledAirportsPromise = null;
      throw err;
    });
  }
  return scheduledAirportsPromise;
}

// For tests: forget the cached dataset.
export function resetAirportCache() {
  scheduledAirportsPromise = null;
}

// The airport closest to (lat, lon), or null for an empty list.
/**
 * @param {number} lat
 * @param {number} lon
 * @param {Airport[]} airports
 * @returns {Airport | null}
 */
export function nearestAirport(lat, lon, airports) {
  /** @type {Airport | null} */
  let nearest = null;
  let nearestKm = Infinity;
  for (const airport of airports) {
    const km = haversineKm(lat, lon, airport.lat, airport.lon);
    if (km < nearestKm) {
      nearestKm = km;
      nearest = airport;
    }
  }
  return nearest;
}

// Nearest scheduled-service airport, or null when the dataset can't be loaded.
/**
 * @param {number} lat
 * @param {number} lon
 * @returns {Promise<Airport | null>}
 */
export async function findNearestAirport(lat, lon) {
  try {
    return nearestAirport(lat, lon, await loadScheduledAirports());
  } catch {
    return null;
  }
}
