// ---- Place search (Photon, by komoot) --------------------------------------
// Locations are looked up live, anywhere in the world, instead of being
// limited to a curated dataset.
//
// This was originally built on Nominatim, but Nominatim's usage policy
// explicitly forbids client-side autocomplete ("Unacceptable Use", which
// "will get you banned"). Photon is also built on OpenStreetMap data, but is
// designed for this live-search use case.
import { fetchWithTimeout } from "./http.js";

/** @typedef {import("./types.js").Place} Place */

export const PHOTON_BASE = "https://photon.komoot.io/api/";
export const GEOCODE_TIMEOUT_MS = 6000;
export const GEOCODE_MAX_SUGGESTIONS = 8;
// Photon often returns the same place several times (the city node, its
// municipal boundary, its railway stations…), so ask for more than we show
// and drop repeats after labelling.
export const GEOCODE_FETCH_LIMIT = 20;
// Only suggest settlements: without this Photon also returns streets,
// canals, railway stations and administrative boundaries, which aren't
// useful trip endpoints. Photon ORs repeated osm_tag filters together.
export const PLACE_TYPES = ["city", "town", "village"];

export function buildPlaceSearchUrl(query) {
  const params = new URLSearchParams({ limit: String(GEOCODE_FETCH_LIMIT), q: query });
  for (const type of PLACE_TYPES) params.append("osm_tag", `place:${type}`);
  return `${PHOTON_BASE}?${params}`;
}

// "Name, Region, Country". The region (state/province) tells same-named
// places apart, e.g. Berlin in Germany vs. New Hampshire vs. Illinois.
export function formatPlaceLabel(props) {
  const locality = props.name || props.city || props.town || props.village;
  const parts = [...new Set([locality, props.state, props.country].filter(Boolean))];
  return parts.join(", ") || "Unknown place";
}

// Turns a Photon GeoJSON response into up to GEOCODE_MAX_SUGGESTIONS
// { label, lat, lon, countryCode, countryName } places, one per label.
/** @returns {Place[]} */
export function parsePhotonResponse(data) {
  const places = [];
  const seenLabels = new Set();
  for (const feature of data?.features || []) {
    const coordinates = feature?.geometry?.coordinates;
    if (!Array.isArray(coordinates)) continue;
    const props = feature.properties || {};
    const label = formatPlaceLabel(props);
    // Same label means the user can't tell them apart anyway; keep the
    // first, since Photon ranks the actual place above its boundary.
    if (seenLabels.has(label)) continue;
    seenLabels.add(label);
    const [lon, lat] = coordinates;
    places.push({
      label,
      lat,
      lon,
      countryCode: props.countrycode ? props.countrycode.toUpperCase() : null,
      countryName: props.country || null,
    });
    if (places.length === GEOCODE_MAX_SUGGESTIONS) break;
  }
  return places;
}

// Returns matching places, or [] on any failure (network, timeout, bad
// response) — a failed lookup simply shows no suggestions.
/**
 * @param {string} query
 * @returns {Promise<Place[]>}
 */
export async function searchPlaces(query) {
  try {
    const data = await fetchWithTimeout(buildPlaceSearchUrl(query), {
      timeoutMs: GEOCODE_TIMEOUT_MS,
      headers: { Accept: "application/json" },
    });
    return parsePhotonResponse(data);
  } catch {
    return [];
  }
}
