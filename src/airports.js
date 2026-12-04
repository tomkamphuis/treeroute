// ---- Nearest-airport lookup -------------------------------------------------
// Finds the nearest airport with REAL scheduled commercial service to any
// given point — no built-in city→airport table. The list comes from
// data/airports.json, served with the site: a ~200 KB extract of the open
// OurAirports dataset (see src/airports-dataset.js for how it's built and
// why that dataset), refreshed weekly by a pull request. Loading it from our
// own site instead of the full ~13 MB OurAirports CSV keeps flights fast on
// mobile and independent of a third party being up.
import { haversineKm } from "./geo.js";
import { fetchWithTimeout } from "./http.js";

/** @typedef {import("./types.js").Airport} Airport */

export const AIRPORTS_URL = new URL("../data/airports.json", import.meta.url).href;
export const AIRPORTS_FETCH_TIMEOUT_MS = 15000;

const isFiniteNumber = (/** @type {unknown} */ value) => typeof value === "number" && Number.isFinite(value);

// Reads data/airports.json's [name, code, lat, lon] rows into airports,
// skipping any malformed row. Throws if the file isn't that shape at all.
/**
 * @param {any} data
 * @returns {Airport[]}
 */
export function parseAirportsJson(data) {
  if (!Array.isArray(data?.airports)) throw new TypeError("airports file has no airports list");
  /** @type {Airport[]} */
  const airports = [];
  for (const row of data.airports) {
    if (!Array.isArray(row)) continue;
    const [name, code, lat, lon] = row;
    if (typeof name !== "string" || !isFiniteNumber(lat) || !isFiniteNumber(lon)) continue;
    airports.push({ name, code: typeof code === "string" && code ? code : null, lat, lon });
  }
  return airports;
}

/** @returns {Promise<Airport[]>} */
export async function fetchScheduledAirports() {
  return parseAirportsJson(await fetchWithTimeout(AIRPORTS_URL, { timeoutMs: AIRPORTS_FETCH_TIMEOUT_MS }));
}

/** @type {Promise<Airport[]> | null} */
let scheduledAirportsPromise = null;

// Cached for the session. A failed load isn't cached, so the next
// calculation retries.
/** @returns {Promise<Airport[]>} */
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
