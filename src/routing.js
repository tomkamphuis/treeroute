// ---- Road routing (public OSRM demo server) -----------------------------------
// Free, no API key, real road-network routing. Only worth calling when a
// ground trip is even plausible.
import { fetchWithTimeout } from "./http.js";

export const OSRM_ROUTE_BASE = "https://router.project-osrm.org/route/v1/driving";
export const GROUND_ROUTE_LOOKUP_MAX_KM = 3000;
export const ROAD_API_TIMEOUT_MS = 7000;
// Used only if the routing API can't be reached at all (offline, blocked) —
// a rough rule-of-thumb correction from straight-line to real road distance.
export const ROAD_DETOUR_FALLBACK_FACTOR = 1.3;

// A vehicle-shuttle train through a tunnel (Eurotunnel's "Le Shuttle" being
// the clearest example; some Alpine tunnels have similar car-shuttle
// services) is tagged mode "ferry" by OSRM's car profile, same as a real
// sea crossing — but it's only a real leg for someone bringing a car. A
// passenger train takes the adjacent dedicated rail tunnel instead (e.g.
// Eurostar through the Channel Tunnel), with no separate boarding at all.
export const SHUTTLE_FERRY_NAME_PATTERN = /shuttle/i;

// Ground-distance results all share this shape:
//   { km, carKm, ferryKm, shuttleKm, source }
// source is "routed" (real route found), "no-route" (API reached but no road
// link exists — e.g. separated by sea with no car ferry either),
// "unavailable" (couldn't reach/parse the API, or too far to bother) or
// "estimated" (straight-line fallback). carKm/ferryKm split out any ferry
// (or vehicle-shuttle) segments OSRM's route includes — without this, a
// route that crosses by ferry would silently be counted as ordinary driving.
/** @typedef {import("./types.js").GroundInfo} GroundInfo */
/** @typedef {import("./types.js").Point} Point */

/**
 * @param {GroundInfo["source"]} source
 * @returns {GroundInfo}
 */
export function noDistance(source) {
  return { km: null, carKm: null, ferryKm: null, shuttleKm: null, source };
}

export function buildRouteUrl(origin, destination) {
  return `${OSRM_ROUTE_BASE}/${origin.lon},${origin.lat};${destination.lon},${destination.lat}?overview=false&steps=true`;
}

// Turns an OSRM /route response into a ground-distance result.
/** @returns {GroundInfo} */
export function parseOsrmRoute(data) {
  if (!data || data.code !== "Ok" || !Array.isArray(data.routes) || data.routes.length === 0) {
    return noDistance("no-route");
  }
  const route = data.routes[0];
  let ferryM = 0;
  let shuttleM = 0;
  for (const leg of route.legs || []) {
    for (const step of leg.steps || []) {
      if (step.mode !== "ferry") continue;
      ferryM += step.distance;
      if (SHUTTLE_FERRY_NAME_PATTERN.test(step.name || "")) shuttleM += step.distance;
    }
  }
  const km = route.distance / 1000;
  const ferryKm = ferryM / 1000;
  return { km, carKm: km - ferryKm, ferryKm, shuttleKm: shuttleM / 1000, source: "routed" };
}

/**
 * @param {Point} origin
 * @param {Point} destination
 * @returns {Promise<GroundInfo>}
 */
export async function fetchRoadDistanceKm(origin, destination) {
  try {
    const data = await fetchWithTimeout(buildRouteUrl(origin, destination), { timeoutMs: ROAD_API_TIMEOUT_MS });
    return parseOsrmRoute(data);
  } catch {
    return noDistance("unavailable");
  }
}

// Resolves the ground (car/train/ferry) distance to use, with graceful
// fallbacks. The fallback estimate assumes no ferry component, since there's
// no way to know the route's composition without reaching the routing API.
/**
 * @param {Point} origin
 * @param {Point} destination
 * @param {number} straightLineKm
 * @returns {Promise<GroundInfo>}
 */
export async function resolveGroundDistance(origin, destination, straightLineKm) {
  if (straightLineKm > GROUND_ROUTE_LOOKUP_MAX_KM) return noDistance("unavailable");
  const result = await fetchRoadDistanceKm(origin, destination);
  if (result.source !== "unavailable") return result;
  const km = straightLineKm * ROAD_DETOUR_FALLBACK_FACTOR;
  return { km, carKm: km, ferryKm: 0, shuttleKm: 0, source: "estimated" };
}
