// ---- Emission model constants (kg CO2e, WTW) -------------------------------
// Source: CO2emissiefactoren.nl, NL factor list 2026 (car, train, flight —
// well-to-wheel; flight figures already include non-CO2 effects via that
// list's own 0.7 uplift on direct CO2, so no separate radiative-forcing
// multiplier is applied here). Ferry uses DEFRA instead, per that same
// advice — the NL list's own ferry figure is flagged by its source as very
// uncertain (~60x higher than DEFRA's). One source, one system boundary,
// visible assumptions, deliberately favoring consistency over false
// precision — see "App-advies: CO2-rekenmodel per reis".
//
// Car: per VEHICLE-km, by fuel. "Unknown/average" is the default when the
// user hasn't said what they drive — it has the biggest effect on the car
// result of anything in this model. Electric uses a flat NL grid-average
// figure by deliberate choice, not a per-trip/per-country lookup: the model
// favors one consistent number over implying a precision (knowing exactly
// where a given EV is charged) the app has no way to actually know.
const CAR_FUEL_FACTORS = {
  unknown: { label: "unknown / average", kgPerKm: 0.19 },
  petrol: { label: "petrol", kgPerKm: 0.196 },
  diesel: { label: "diesel", kgPerKm: 0.224 },
  lpg: { label: "LPG", kgPerKm: 0.184 },
  cng: { label: "CNG", kgPerKm: 0.202 },
  phev: { label: "plug-in hybrid", kgPerKm: 0.18 },
  electric: { label: "electric, NL grid avg.", kgPerKm: 0.056 },
  hydrogen: { label: "hydrogen (grey)", kgPerKm: 0.126 },
};
const DEFAULT_CAR_FUEL = "unknown";
const CAR_SEATS_PER_VEHICLE = 5; // one car per 5 travelers, beyond that another car

// Train: per PASSENGER-km. International (crossing a border) is lower than
// domestic because international intercity/high-speed services are more
// consistently electrified than a national network's full mix (including
// regional diesel lines) — the model only distinguishes these two cases,
// not actual traction type per leg.
const TRAIN_DOMESTIC_KG_PER_PAX_KM = 0.03;
const TRAIN_INTERNATIONAL_KG_PER_PAX_KM = 0.024;

// (v2) Short-trip modes: below SHORT_TRIP_MAX_KM, walking/cycling, bus and
// local train are genuinely competing options, not just "the car" — so
// they're shown alongside it instead of only appearing via Train/Ferry
// mode. Walking/cycling itself is 0 kg (a regular bicycle; e-bikes aren't
// modeled) and only shown up to the shorter WALK_MAX_KM, since beyond that
// it stops being a realistic alternative worth listing.
const BUS_KG_PER_PAX_KM = 0.104;
const SHORT_TRIP_MAX_KM = 15;
const WALK_MAX_KM = 5;

// Flight: per PASSENGER-km, by distance class on the great-circle distance
// itself (not the detour-inflated one) — short-haul is disproportionately
// worse per km because takeoff/landing dominate a short flight. 1.08
// converts great-circle to a realistic flown distance. (v2) There's no
// fixed minimum distance any more — a flight is shown whenever a scheduled
// flight is found to exist (both ends have a nearby airport with real
// scheduled service), since a short-but-busy route like Amsterdam–London
// was previously hidden by a flat 500 km floor despite being one of
// Europe's busiest air routes.
const FLIGHT_SHORT_KG_PER_PAX_KM = 0.234; // great-circle < 700 km
const FLIGHT_MEDIUM_KG_PER_PAX_KM = 0.172; // 700–2500 km
const FLIGHT_LONG_KG_PER_PAX_KM = 0.157; // > 2500 km
const FLIGHT_SHORT_MAX_KM = 700;
const FLIGHT_LONG_MIN_KM = 2500;
const FLIGHT_DETOUR_FACTOR = 1.08;

// (v2) Non-CO2 share of the flight total (contrails, NOx etc.), shown
// separately so it's clear why flying outscores some other calculators —
// these are the TTW ("tank-to-wheel"/combustion) portion of each distance
// band's factor, and 0.7/1.7 is the non-CO2 uplift already baked into the
// Dutch list's WTW figure, backed out again just for display.
const FLIGHT_TTW_SHORT = 0.202;
const FLIGHT_TTW_MEDIUM = 0.152;
const FLIGHT_TTW_LONG = 0.14;
const NON_CO2_SHARE_OF_TTW = 0.7 / 1.7;

// Ferry: per PASSENGER-km — unlike car, this is never shared across a
// vehicle's occupants ("elke inzittende telt; niet delen" — every occupant
// counts, not divided). Two DEFRA-based variants: traveling with a car
// aboard vs. as a foot passenger (e.g. arriving by train/bus).
const FERRY_CAR_KG_PER_PAX_KM = 0.158;
const FERRY_FOOT_KG_PER_PAX_KM = 0.023;
// For a manually-chosen ferry crossing, straight-line distance (with a
// modest detour factor for coastlines/port approaches) is the right basis —
// not a road-routed distance, which may reflect a completely different,
// land-based path (e.g. via the Channel Tunnel) that has nothing to do with
// the direct sea crossing being asked about.
const FERRY_DETOUR_FACTOR = 1.15;
// Manually choosing Ferry has no way to confirm a real crossing exists for
// the chosen places at all — there's no ferry-route dataset behind it, just
// a distance multiplied by a factor. Beyond this distance, no real single
// direct ferry line is remotely plausible (the longest real routes, e.g.
// Mediterranean or Baltic long-hauls, are still well under this), so it's
// flagged as almost certainly not a real itinerary rather than silently
// computed as if it were one.
const FERRY_PLAUSIBLE_MAX_KM = 1000;

// Trip-shape thresholds: below this, go by car; below the next one, by train;
// beyond that, fly (with short car legs to/from each city's own airport).
// Not from the model document — its own distance-tiering is per mode
// (flight's 500 km minimum below), not a car/train/flight decision rule, so
// this app's existing thresholds are kept as-is.
const CAR_DIRECT_MAX_KM = 300;
const TRAIN_DIRECT_MAX_KM = 1000;

// ---- Tree compensation display ---------------------------------------
// Per "Compensation display: tree-years and time to absorb" — two linked
// figures: tree-years (how big the emission is, E/k) and years to absorb
// for a concrete number of trees (E/(N*k*s)). Always a central value with
// a favourable/unfavourable range, never a claim that the trip is
// "compensated" — the emission happens in hours, uptake takes years.
// k = CO2 uptake per tree per year (kg); s = survival rate of newly
// planted trees. Sources are secondary (a LinkedIn article for k, general
// monitoring figures for s) — explicitly flagged in the source doc as
// needing a proper forestry citation before any real launch.
const TREE_YEARS_K_LOW = 40; // favourable
const TREE_YEARS_K_MID = 24; // central
const TREE_YEARS_K_HIGH = 10; // unfavourable
const TREE_SURVIVAL_LOW = 0.8; // favourable
const TREE_SURVIVAL_MID = 0.7; // central
const TREE_SURVIVAL_HIGH = 0.5; // unfavourable
const TREE_HORIZON_YEARS = 30; // a 30-year-old tree has stored ~1 tonne CO2
// Below this (= 1 tree-year at the central rate), the figure adds nothing.
const COMPENSATION_MIN_KG = TREE_YEARS_K_MID;

// For the "greener alternative" comparison: beyond these distances the mode
// is no longer a realistic option, so it's left out of the comparison.
const CAR_FEASIBLE_MAX_KM = 1500;
const TRAIN_FEASIBLE_MAX_KM = 2500;

// Only a genuinely short, local-scale hop is where "there might not be a
// real direct line at all" is a realistic concern (e.g. two small towns).
// A route between two sizeable places, or any international one (the model
// already assumes real rail service there via its own domestic/
// international rate split), is a safe bet and doesn't need that caveat —
// it was previously shown for every train result regardless of distance,
// including a 539 km Amsterdam–London Eurostar trip.
const LOCAL_TRAIN_CAVEAT_MAX_KM = 100;

// Only surface an alternative if it actually saves a meaningful amount.
const ALT_MIN_SAVINGS_PCT = 0.15;

const MODE_LABELS = { car: "Driving", train: "The train", flight: "Flying", ferry: "The ferry" };

// ---- Distance -------------------------------------------------------------
function toRad(deg) {
  return (deg * Math.PI) / 180;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// Public OSRM demo routing server — free, no API key, real road-network
// routing. Only worth calling when a ground trip is even plausible.
const OSRM_ROUTE_BASE = "https://router.project-osrm.org/route/v1/driving";
const GROUND_ROUTE_LOOKUP_MAX_KM = 3000;
const ROAD_API_TIMEOUT_MS = 7000;
// Used only if the routing API can't be reached at all (offline, blocked) —
// a rough rule-of-thumb correction from straight-line to real road distance.
const ROAD_DETOUR_FALLBACK_FACTOR = 1.3;

// Returns { km, carKm, ferryKm, source }. source is "routed" (real route
// found), "no-route" (API reached but no road link exists — e.g. separated
// by sea with no car ferry either) or "unavailable" (couldn't reach/parse
// the API at all). carKm/ferryKm split out any ferry (or vehicle-shuttle,
// e.g. the Channel Tunnel "Le Shuttle") segments OSRM's own route includes —
// without this, a route that crosses by ferry would silently get counted as
// ordinary driving, factor and all.
// A vehicle-shuttle train through a tunnel (Eurotunnel's "Le Shuttle" being
// the clearest example; some Alpine tunnels have similar car-shuttle
// services) is tagged mode "ferry" by OSRM's car profile, same as a real
// sea crossing — but it's only a real leg for someone bringing a car. A
// passenger train takes the adjacent dedicated rail tunnel instead (e.g.
// Eurostar through the Channel Tunnel), with no separate boarding at all,
// so this distinction matters for whether Train mode should split out a
// Ferry leg at all.
const SHUTTLE_FERRY_NAME_PATTERN = /shuttle/i;

async function fetchRoadDistanceKm(origin, destination) {
  const url = `${OSRM_ROUTE_BASE}/${origin.lon},${origin.lat};${destination.lon},${destination.lat}?overview=false&steps=true`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), ROAD_API_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(timeoutId);
    if (!response.ok) return { km: null, carKm: null, ferryKm: null, shuttleKm: null, source: "unavailable" };
    const data = await response.json();
    if (data.code !== "Ok" || !data.routes || !data.routes.length) {
      return { km: null, carKm: null, ferryKm: null, shuttleKm: null, source: "no-route" };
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
    const ferryKm = ferryM / 1000;
    const shuttleKm = shuttleM / 1000;
    const km = route.distance / 1000;
    return { km, carKm: km - ferryKm, ferryKm, shuttleKm, source: "routed" };
  } catch (err) {
    clearTimeout(timeoutId);
    return { km: null, carKm: null, ferryKm: null, shuttleKm: null, source: "unavailable" };
  }
}

// Resolves the ground (car/train/ferry) distance to use, with graceful
// fallbacks. The fallback estimate assumes no ferry component, since there's
// no way to know the route's composition without reaching the routing API.
async function resolveGroundDistance(origin, destination, straightLineKm) {
  if (straightLineKm > GROUND_ROUTE_LOOKUP_MAX_KM) {
    return { km: null, carKm: null, ferryKm: null, shuttleKm: null, source: "unavailable" };
  }
  const result = await fetchRoadDistanceKm(origin, destination);
  if (result.source === "routed") return result;
  if (result.source === "no-route") return result;
  const km = straightLineKm * ROAD_DETOUR_FALLBACK_FACTOR;
  return { km, carKm: km, ferryKm: 0, shuttleKm: 0, source: "estimated" };
}

// ---- Place search (Photon, by komoot) --------------------------------------
// Replaces any built-in city list: locations are looked up live, anywhere in
// the world, instead of being limited to a curated dataset.
//
// This was originally built on Nominatim, which is what OSRM/OurAirports'
// sibling project publishes as its own search API — but Nominatim's usage
// policy explicitly forbids exactly this: "Auto-complete search: ... you
// must not implement such a service on the client side using the API"
// (listed under "Unacceptable Use", which "will get you banned"). Photon is
// also built on OpenStreetMap data, but is designed for this live-search
// use case, so it's the compliant choice for an as-you-type suggestion box.
const PHOTON_BASE = "https://photon.komoot.io/api/";
const GEOCODE_TIMEOUT_MS = 6000;
const GEOCODE_MIN_CHARS = 3;
const GEOCODE_DEBOUNCE_MS = 400;

const GEOCODE_MAX_SUGGESTIONS = 8;
// Photon often returns the same place several times (the city node, its
// municipal boundary, its railway stations…), so ask for more than we show
// and drop repeats after labelling.
const GEOCODE_FETCH_LIMIT = 20;

// Only suggest settlements: cities, towns and villages. Without this Photon
// also returns streets, canals, railway stations and administrative
// boundaries, which aren't useful trip endpoints. Photon ORs repeated
// osm_tag filters together.
const PLACE_TYPE_FILTER = ["city", "town", "village"]
  .map((type) => `&osm_tag=place:${type}`)
  .join("");

// "Name, Region, Country". The region (state/province) tells same-named
// places apart, e.g. Berlin in Germany vs. New Hampshire vs. Illinois.
function formatPlaceLabel(props) {
  const locality = props.name || props.city || props.town || props.village;
  const parts = [locality, props.state, props.country].filter(Boolean);
  const unique = parts.filter((part, i) => parts.indexOf(part) === i);
  return unique.join(", ") || "Unknown place";
}

// Returns a list of { label, lat, lon, countryCode, countryName }, or [] on
// failure/timeout. countryCode is the ISO alpha-2 code Photon resolves —
// used later to decide the domestic/international train rate.
async function searchPlaces(query) {
  const url = `${PHOTON_BASE}?limit=${GEOCODE_FETCH_LIMIT}&q=${encodeURIComponent(query)}${PLACE_TYPE_FILTER}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), GEOCODE_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
    clearTimeout(timeoutId);
    if (!response.ok) return [];
    const data = await response.json();
    return (data.features || [])
      .filter((f) => f.geometry && Array.isArray(f.geometry.coordinates))
      .map((f) => {
        const props = f.properties || {};
        const [lon, lat] = f.geometry.coordinates;
        return {
          label: formatPlaceLabel(props),
          lat,
          lon,
          countryCode: props.countrycode ? props.countrycode.toUpperCase() : null,
          countryName: props.country || null,
        };
      })
      // Same label means the user can't tell them apart anyway; keep the
      // first, since Photon ranks the actual place above its boundary or
      // stations.
      .filter((place, i, all) => all.findIndex((p) => p.label === place.label) === i)
      .slice(0, GEOCODE_MAX_SUGGESTIONS);
  } catch (err) {
    clearTimeout(timeoutId);
    return [];
  }
}

// ---- Nearest-airport lookup (OurAirports open dataset) ---------------------
// Finds the nearest airport with REAL scheduled commercial service to any
// given point — no built-in city→airport table. Earlier attempts queried
// OSM directly (via Overpass, then via Nominatim's free-text "airport"
// search), but both surfaced glider strips, military airbases and private
// airfields with no actual flights (e.g. "Vliegveld Salland" near Wierden —
// a small glider field, not somewhere you can catch a plane). OurAirports
// publishes an open, regularly-updated dataset with an explicit
// scheduled_service flag, which is the one reliable signal for "you can
// actually fly from here" — so this fetches that dataset once per session
// and filters strictly on it, instead of guessing from a name or tag.
const AIRPORTS_CSV_URL = "https://davidmegginson.github.io/ourairports-data/airports.csv";
const AIRPORTS_FETCH_TIMEOUT_MS = 15000;
const REAL_AIRPORT_TYPES = new Set(["large_airport", "medium_airport", "small_airport"]);

let scheduledAirportsPromise = null;

// Minimal CSV line parser: handles quoted fields, commas inside quotes, and
// "" as an escaped quote — the dataset mixes quoted strings and bare numbers.
function parseCsvLine(line) {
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

async function fetchScheduledAirports() {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), AIRPORTS_FETCH_TIMEOUT_MS);
  const response = await fetch(AIRPORTS_CSV_URL, { signal: controller.signal });
  clearTimeout(timeoutId);
  if (!response.ok) throw new Error(`airports dataset fetch failed: ${response.status}`);
  const text = await response.text();
  const lines = text.split("\n");
  const headers = parseCsvLine(lines[0]);
  const col = {};
  headers.forEach((h, i) => (col[h] = i));

  const airports = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const fields = parseCsvLine(line);
    if (fields[col.scheduled_service] !== "yes") continue;
    if (!REAL_AIRPORT_TYPES.has(fields[col.type])) continue;
    const lat = parseFloat(fields[col.latitude_deg]);
    const lon = parseFloat(fields[col.longitude_deg]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    airports.push({ name: fields[col.name], lat, lon, code: fields[col.iata_code] || null });
  }
  return airports;
}

// Cached for the session — this is a ~13 MB dataset, not something to
// re-fetch on every calculation.
function loadScheduledAirports() {
  if (!scheduledAirportsPromise) {
    scheduledAirportsPromise = fetchScheduledAirports().catch((err) => {
      scheduledAirportsPromise = null; // allow a retry on the next calculation
      throw err;
    });
  }
  return scheduledAirportsPromise;
}

async function findNearestAirport(lat, lon) {
  let airports;
  try {
    airports = await loadScheduledAirports();
  } catch (err) {
    return null;
  }

  let nearest = null;
  let nearestKm = Infinity;
  for (const airport of airports) {
    const d = haversineKm(lat, lon, airport.lat, airport.lon);
    if (d < nearestKm) {
      nearestKm = d;
      nearest = airport;
    }
  }
  return nearest;
}

// Resolves the kg CO2e/vehicle-km factor and display label for the chosen
// car fuel type — a flat table lookup; see the Car fuel comment above for
// why "electric" isn't computed per trip/country here.
function resolveCarFuelInfo(carFuelKey) {
  const fuel = CAR_FUEL_FACTORS[carFuelKey] || CAR_FUEL_FACTORS[DEFAULT_CAR_FUEL];
  return { kgPerKm: fuel.kgPerKm, label: fuel.label };
}

// ---- Emission legs ---------------------------------------------------------
function carLeg(label, distanceKm, travelers, carFuelInfo) {
  const fuel = carFuelInfo || CAR_FUEL_FACTORS[DEFAULT_CAR_FUEL];
  const numCars = Math.ceil(travelers / CAR_SEATS_PER_VEHICLE);
  const totalKg = fuel.kgPerKm * distanceKm * numCars;
  const carWord = numCars > 1 ? "cars" : "car";
  return {
    icon: "🚗",
    mode: label,
    distanceKm,
    detail: `${fuel.kgPerKm.toFixed(3)} kg CO2e/vehicle-km (${fuel.label}) × ${distanceKm.toFixed(
      0
    )} km × ${numCars} ${carWord}`,
    totalKg,
  };
}

// Ferry: per passenger-km, never shared across a car's occupants (unlike
// carLeg) — every traveler's share counts in full, car or no car.
function ferryLeg(distanceKm, travelers, variant) {
  const isCarFerry = variant !== "foot";
  const factor = isCarFerry ? FERRY_CAR_KG_PER_PAX_KM : FERRY_FOOT_KG_PER_PAX_KM;
  const totalKg = factor * distanceKm * travelers;
  return {
    icon: "⛴️",
    mode: "Ferry",
    distanceKm,
    detail: `${factor} kg CO2e/passenger-km (${
      isCarFerry ? "passenger with car" : "foot passenger"
    }) × ${distanceKm.toFixed(0)} km × ${travelers} traveler${travelers > 1 ? "s" : ""}`,
    totalKg,
  };
}

// Train: domestic vs. international rate — see the constants' comment for
// why these two bands, not actual per-leg traction type.
function trainLeg(distanceKm, travelers, isInternational) {
  const factor = isInternational ? TRAIN_INTERNATIONAL_KG_PER_PAX_KM : TRAIN_DOMESTIC_KG_PER_PAX_KM;
  const totalKg = factor * distanceKm * travelers;
  return {
    icon: "🚆",
    mode: "Train",
    distanceKm,
    detail: `${factor} kg CO2e/passenger-km (${
      isInternational ? "international" : "domestic"
    }) × ${distanceKm.toFixed(0)} km × ${travelers} traveler${travelers > 1 ? "s" : ""}`,
    totalKg,
  };
}

// (v2) Short-trip-only modes — see SHORT_TRIP_MAX_KM/WALK_MAX_KM above.
function busLeg(distanceKm, travelers) {
  const totalKg = BUS_KG_PER_PAX_KM * distanceKm * travelers;
  return {
    icon: "🚌",
    mode: "Bus",
    distanceKm,
    detail: `${BUS_KG_PER_PAX_KM} kg CO2e/passenger-km (average, fuel unknown) × ${distanceKm.toFixed(
      0
    )} km × ${travelers} traveler${travelers > 1 ? "s" : ""}`,
    totalKg,
  };
}

function walkBikeLeg(distanceKm, travelers) {
  return {
    icon: "🚶",
    mode: "Walking / cycling",
    distanceKm,
    detail: `0 kg CO2e in the use phase (regular bicycle; e-bikes not modeled) × ${distanceKm.toFixed(0)} km`,
    totalKg: 0,
  };
}

// Flight distance is measured between the two actual points given — airport
// to airport when both are known, or city to city as a fallback. The
// distance class is decided on the great-circle distance itself, not the
// detour-inflated one — a short flight is disproportionately worse per km.
function flightLeg(originPoint, destinationPoint, travelers) {
  const greatCircleKm = haversineKm(originPoint.lat, originPoint.lon, destinationPoint.lat, destinationPoint.lon);
  const flightKm = greatCircleKm * FLIGHT_DETOUR_FACTOR;
  let factor, ttwFactor;
  if (greatCircleKm < FLIGHT_SHORT_MAX_KM) {
    factor = FLIGHT_SHORT_KG_PER_PAX_KM;
    ttwFactor = FLIGHT_TTW_SHORT;
  } else if (greatCircleKm <= FLIGHT_LONG_MIN_KM) {
    factor = FLIGHT_MEDIUM_KG_PER_PAX_KM;
    ttwFactor = FLIGHT_TTW_MEDIUM;
  } else {
    factor = FLIGHT_LONG_KG_PER_PAX_KM;
    ttwFactor = FLIGHT_TTW_LONG;
  }
  const totalKg = factor * flightKm * travelers;
  // (v2) Shown separately, not added on top — it's already part of totalKg.
  const nonCo2Kg = ttwFactor * NON_CO2_SHARE_OF_TTW * flightKm * travelers;
  const routeTag = originPoint.code && destinationPoint.code ? `${originPoint.code}→${destinationPoint.code}, ` : "";
  return {
    icon: "✈️",
    mode: "Flight",
    distanceKm: flightKm,
    detail: `${factor} kg CO2e/passenger-km × ${flightKm.toFixed(0)} km (${routeTag}incl. routing) × ${travelers} traveler${
      travelers > 1 ? "s" : ""
    }`,
    totalKg,
    nonCo2Kg,
  };
}

// Real driving distance between a point (city or airport) and another, via
// the same routing API used for city-to-city legs.
async function pointToPointDistance(pointA, pointB) {
  const straightLineKm = haversineKm(pointA.lat, pointA.lon, pointB.lat, pointB.lon);
  return resolveGroundDistance(pointA, pointB, straightLineKm);
}

async function buildFlightLegs(origin, destination, travelers, carFuelInfo) {
  const [originAirport, destinationAirport] = await Promise.all([
    findNearestAirport(origin.lat, origin.lon),
    findNearestAirport(destination.lat, destination.lon),
  ]);

  if (!originAirport || !destinationAirport) {
    return {
      legs: [flightLeg(origin, destination, travelers)],
      originTransfer: null,
      destinationTransfer: null,
      airportLookupFailed: true,
      originAirport: null,
      destinationAirport: null,
    };
  }

  const [originTransfer, destinationTransfer] = await Promise.all([
    pointToPointDistance(origin, originAirport),
    pointToPointDistance(destinationAirport, destination),
  ]);
  const originKm =
    originTransfer.km != null ? originTransfer.km : haversineKm(origin.lat, origin.lon, originAirport.lat, originAirport.lon);
  const destinationKm =
    destinationTransfer.km != null
      ? destinationTransfer.km
      : haversineKm(destinationAirport.lat, destinationAirport.lon, destination.lat, destination.lon);

  const legs = [
    carLeg(`Car to ${originAirport.name}`, originKm, travelers, carFuelInfo),
    flightLeg(originAirport, destinationAirport, travelers),
    carLeg(`Car from ${destinationAirport.name}`, destinationKm, travelers, carFuelInfo),
  ];
  return { legs, originTransfer, destinationTransfer, airportLookupFailed: false, originAirport, destinationAirport };
}

// Splits a routed ground distance into a land leg (car or train) + Ferry
// when the route included a ferry/vehicle-shuttle segment, otherwise just
// the one land leg. A car ferry carries the car itself (per-passenger
// factor, no car-sharing discount); a ferry reached by train/bus is a foot
// passenger instead.
function groundModeLegs(groundInfo, straightLineKm, travelers, mode, carFuelInfo, isInternationalTrain) {
  const landLeg = (km) =>
    mode === "car" ? carLeg("Car", km, travelers, carFuelInfo) : trainLeg(km, travelers, isInternationalTrain);

  const carKm = groundInfo.carKm != null ? groundInfo.carKm : 0;
  const shuttleKm = groundInfo.shuttleKm || 0;
  // For a car, every "ferry"-tagged segment is a real leg — a car genuinely
  // boards a vehicle shuttle like the Channel Tunnel's Le Shuttle. For a
  // train, that same tunnel crossing is just more rail (a passenger train
  // takes Eurostar through the adjacent tunnel, no separate boarding) — so
  // only a real sea ferry (the non-shuttle remainder) is split out here.
  const ferryKm = mode === "car" ? groundInfo.ferryKm || 0 : (groundInfo.ferryKm || 0) - shuttleKm;
  const landKm = mode === "car" ? carKm : carKm + shuttleKm;

  if (ferryKm > 1) {
    const legs = [];
    if (landKm > 1) legs.push(landLeg(landKm));
    legs.push(ferryLeg(ferryKm, travelers, mode === "car" ? "car" : "foot"));
    return legs;
  }
  const km = groundInfo.km != null ? landKm + ferryKm : straightLineKm;
  return [landLeg(km)];
}

// Whether two places are in different countries — used to pick the train
// rate. Defaults to domestic (the more common case, and the model's own
// "unknown" default) when a country code is missing for either place.
function isInternationalTrip(origin, destination) {
  return Boolean(origin.countryCode && destination.countryCode && origin.countryCode !== destination.countryCode);
}

// A round trip means every leg is actually traveled twice (there and back),
// so its distance and footprint double — but the detail text is kept
// traceable to what was multiplied, rather than silently baking it in.
function applyTripMultiplier(leg, multiplier) {
  if (multiplier === 1) return leg;
  return {
    ...leg,
    distanceKm: leg.distanceKm * multiplier,
    totalKg: leg.totalKg * multiplier,
    nonCo2Kg: leg.nonCo2Kg != null ? leg.nonCo2Kg * multiplier : leg.nonCo2Kg,
    detail: `${leg.detail} × ${multiplier} (round trip)`,
  };
}

// groundInfo.km may be null (no realistic road route — e.g. separated by sea
// with no car ferry either, or too far to have bothered checking).
// straightLineKm is always available. tripMultiplier is 2 for a round trip,
// 1 for one-way — it's applied to the finished legs, never to the distance
// used to decide which mode is realistic (that's a one-way question).
async function buildTripLegs(
  origin,
  destination,
  groundInfo,
  straightLineKm,
  travelers,
  modeOverride,
  carFuelInfo,
  tripMultiplier
) {
  const groundKm = groundInfo.km;
  let primaryMode = modeOverride;
  if (!primaryMode || primaryMode === "auto") {
    if (groundKm != null && groundKm <= CAR_DIRECT_MAX_KM) primaryMode = "car";
    else if (groundKm != null && groundKm <= TRAIN_DIRECT_MAX_KM) primaryMode = "train";
    else primaryMode = "flight";
  }

  const isInternationalTrain = isInternationalTrip(origin, destination);

  let legs;
  let originTransfer = null;
  let destinationTransfer = null;
  let airportLookupFailed = false;
  let originAirport = null;
  let destinationAirport = null;

  if (primaryMode === "flight") {
    ({ legs, originTransfer, destinationTransfer, airportLookupFailed, originAirport, destinationAirport } =
      await buildFlightLegs(origin, destination, travelers, carFuelInfo));
  } else if (primaryMode === "ferry") {
    legs = [ferryLeg(straightLineKm * FERRY_DETOUR_FACTOR, travelers, "car")];
  } else {
    legs = groundModeLegs(groundInfo, straightLineKm, travelers, primaryMode, carFuelInfo, isInternationalTrain);
  }

  legs = legs.map((leg) => applyTripMultiplier(leg, tripMultiplier));
  return { primaryMode, legs, originTransfer, destinationTransfer, airportLookupFailed, originAirport, destinationAirport };
}

// When the chosen ground mode isn't realistic for this trip, or an airport
// couldn't be found/routed for real, warn that the numbers are illustrative
// rather than a real travel option.
function feasibilityWarning(
  mode,
  groundKm,
  groundSource,
  straightLineKm,
  originTransfer,
  destinationTransfer,
  airportLookupFailed,
  hasFerryCrossing
) {
  if (mode === "flight") {
    if (airportLookupFailed) {
      return {
        level: "info",
        text: `ℹ️ Couldn't find a specific airport near one of these places, so this uses straight-line distance between the places themselves rather than real airport-to-airport routing.`,
      };
    }
    if (
      (originTransfer && originTransfer.source === "estimated") ||
      (destinationTransfer && destinationTransfer.source === "estimated")
    ) {
      return {
        level: "info",
        text: `ℹ️ Couldn't reach the routing service for the airport transfer, so that leg's distance is estimated from straight-line distance rather than an actual route.`,
      };
    }
    return null;
  }
  if (mode === "ferry") {
    if (straightLineKm > FERRY_PLAUSIBLE_MAX_KM) {
      return {
        level: "warning",
        text: `⚠️ ${straightLineKm.toFixed(
          0
        )} km is far beyond any real single ferry crossing — there's almost certainly no direct ferry service between these places. Treat this as illustrative only, not a real itinerary.`,
      };
    }
    return {
      level: "info",
      text: `ℹ️ This assumes a direct ferry crossing exists between these places. The app can't verify real ferry routes or port access — only use Ferry mode for a crossing you already know operates.`,
    };
  }
  const usedKm = groundKm != null ? groundKm : null;
  if (groundSource === "no-route") {
    return {
      level: "warning",
      text: `⚠️ No drivable (or ferry) route was found between these places — this falls back to straight-line distance and should be treated as illustrative only.`,
    };
  }
  if (mode === "car" || mode === "train") {
    const feasibleMax = mode === "car" ? CAR_FEASIBLE_MAX_KM : TRAIN_FEASIBLE_MAX_KM;
    if (usedKm != null && usedKm > feasibleMax) {
      return {
        level: "warning",
        text: `⚠️ ${usedKm.toFixed(0)} km in one go isn't a realistic direct ${
          mode === "car" ? "car trip" : "train journey"
        } — treat this as an illustrative estimate only.`,
      };
    }
  }
  if (groundSource === "estimated") {
    return {
      level: "info",
      text: `ℹ️ Couldn't reach the routing service, so the road distance (${usedKm.toFixed(
        0
      )} km) is estimated from straight-line distance rather than an actual route.`,
    };
  }
  if (mode === "train") {
    // A real (non-shuttle) ferry leg means this trip genuinely can't be
    // done by train alone — there's no rail link across open sea, so the
    // generic "can't confirm a direct line" caveat below (written for a
    // plain local hop) would be actively misleading here. The Ferry leg
    // itself already shows up separately with its own figures.
    if (hasFerryCrossing) {
      return {
        level: "info",
        text: `ℹ️ This route needs a real sea crossing — not a single direct train. The Ferry leg below covers that crossing; the rail portions assume a station and service exist along the way.`,
      };
    }
    // There's no rail-network API behind this — road distance stands in for
    // rail distance, and nothing here confirms a station or a direct line
    // actually connects these two specific places. Only shown for a
    // genuinely short, local-scale hop — see LOCAL_TRAIN_CAVEAT_MAX_KM.
    if (usedKm != null && usedKm <= LOCAL_TRAIN_CAVEAT_MAX_KM) {
      return {
        level: "info",
        text: `ℹ️ Rail distance is approximated from the road route — the app can't confirm a station or a direct line actually connects these two places, especially for a short, local hop.`,
      };
    }
    return null;
  }
  return null;
}

// Total footprint for each ground mode, covering the whole trip, so the
// chosen trip can be compared against its alternatives. A mode is left out
// when there's no realistic road distance for it or the distance makes it
// impractical. Flight isn't included here: at any distance where car/train
// are feasible (≤2500 km), flying never comes out meaningfully greener once
// airport transfers are counted, so it's not worth comparing against.
function scenarioTotals(groundKm, travelers, carFuelInfo, isInternationalTrain, tripMultiplier) {
  const scenarios = {};
  if (groundKm != null && groundKm <= CAR_FEASIBLE_MAX_KM) {
    scenarios.car = carLeg("Car", groundKm, travelers, carFuelInfo).totalKg * tripMultiplier;
  }
  if (groundKm != null && groundKm <= TRAIN_FEASIBLE_MAX_KM) {
    scenarios.train = trainLeg(groundKm, travelers, isInternationalTrain).totalKg * tripMultiplier;
  }
  return scenarios;
}

// Picks the lowest-emission alternative to the chosen mode, if it would
// save at least ALT_MIN_SAVINGS_PCT compared to the primary total.
function findGreenerAlternative(primaryMode, primaryTotalKg, groundKm, travelers, carFuelInfo, isInternationalTrain, tripMultiplier) {
  const scenarios = scenarioTotals(groundKm, travelers, carFuelInfo, isInternationalTrain, tripMultiplier);
  let bestMode = null;
  let bestKg = primaryTotalKg;
  for (const [mode, kg] of Object.entries(scenarios)) {
    if (mode === primaryMode) continue;
    if (kg < bestKg) {
      bestMode = mode;
      bestKg = kg;
    }
  }
  if (!bestMode) return null;
  const savingsPct = (primaryTotalKg - bestKg) / primaryTotalKg;
  if (savingsPct < ALT_MIN_SAVINGS_PCT) return null;
  return { mode: bestMode, totalKg: bestKg, savingsPct };
}

// (v2) On a short trip, walking/cycling, bus and local train are genuine
// alternatives worth showing next to the car — not just the one picked
// "primary" mode. Returns legs sorted lowest-footprint first, or [] when
// the trip is too long for this to apply (SHORT_TRIP_MAX_KM uses the same
// ground distance as the rest of the trip, falling back to straight-line
// when no road route was found).
function buildShortTripOptions(groundKm, straightLineKm, travelers, isInternationalTrain, tripMultiplier) {
  const distanceKm = groundKm != null ? groundKm : straightLineKm;
  if (distanceKm > SHORT_TRIP_MAX_KM) return [];

  const legs = [];
  if (distanceKm <= WALK_MAX_KM) legs.push(walkBikeLeg(distanceKm, travelers));
  legs.push(busLeg(distanceKm, travelers));
  legs.push({ ...trainLeg(distanceKm, travelers, isInternationalTrain), mode: "Local train" });

  return legs.map((leg) => applyTripMultiplier(leg, tripMultiplier)).sort((a, b) => a.totalKg - b.totalKg);
}

// ---- Live place search (autocomplete) --------------------------------------
function setupPlaceSearch(inputId, suggestionsId) {
  const input = document.getElementById(inputId);
  const box = document.getElementById(suggestionsId);
  let activeIndex = -1;
  let matches = [];
  let debounceTimer = null;
  let requestToken = 0;

  input.selectedPlace = null;

  function render(status) {
    box.innerHTML = "";
    if (status === "loading") {
      box.innerHTML = '<div class="suggestion-empty">Searching…</div>';
      box.classList.add("open");
      return;
    }
    if (matches.length === 0) {
      box.innerHTML = '<div class="suggestion-empty">No matching place found</div>';
      box.classList.add("open");
      return;
    }
    matches.forEach((place, i) => {
      const item = document.createElement("div");
      item.className = "suggestion-item" + (i === activeIndex ? " active" : "");
      item.textContent = place.label;
      item.addEventListener("mousedown", (e) => {
        e.preventDefault();
        selectPlace(place);
      });
      box.appendChild(item);
    });
    box.classList.add("open");
  }

  function selectPlace(place) {
    input.value = place.label;
    input.selectedPlace = place;
    matches = [];
    activeIndex = -1;
    box.classList.remove("open");
  }

  input.addEventListener("input", () => {
    input.selectedPlace = null;
    const query = input.value.trim();
    activeIndex = -1;
    clearTimeout(debounceTimer);

    if (query.length < GEOCODE_MIN_CHARS) {
      matches = [];
      box.classList.remove("open");
      return;
    }

    const myToken = ++requestToken;
    render("loading");
    debounceTimer = setTimeout(async () => {
      const results = await searchPlaces(query);
      if (myToken !== requestToken) return; // a newer keystroke superseded this request
      matches = results;
      render("results");
    }, GEOCODE_DEBOUNCE_MS);
  });

  input.addEventListener("keydown", (e) => {
    if (!box.classList.contains("open") || matches.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      activeIndex = (activeIndex + 1) % matches.length;
      render("results");
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      activeIndex = (activeIndex - 1 + matches.length) % matches.length;
      render("results");
    } else if (e.key === "Enter") {
      e.preventDefault();
      const pick = matches[activeIndex] || matches[0];
      if (pick) selectPlace(pick);
    } else if (e.key === "Escape") {
      box.classList.remove("open");
    }
  });

  input.addEventListener("blur", () => {
    setTimeout(() => box.classList.remove("open"), 150);
  });

  return input;
}

// ---- Pixel map data ---------------------------------------------------------
// Builds what the pixel-art world map backdrop should plot for the
// calculated trip — pure data (lat/lng points and the arcs connecting
// them), with no rendering logic of its own (see pixelmap.js). Ground modes
// (car/train/ferry) get one arc straight between the two places; a flight
// gets three — short ground "legs" to and from each airport, with a
// highlighted long-haul arc between them.
const GLOBE_ORIGIN_COLOR = "#22d3ee";
const GLOBE_DESTINATION_COLOR = "#f472b6";
const GLOBE_AIRPORT_COLOR = "#94a3b8";
const GLOBE_GROUND_ARC_COLOR = "#5eead4";
const GLOBE_MODE_ARC_COLORS = { car: "#38bdf8", train: "#34d399", ferry: "#60a5fa" };
const GLOBE_FLIGHT_ARC_COLOR = "#fbbf24";

function buildGlobeData(origin, destination, primaryMode, originAirport, destinationAirport) {
  const originPoint = { lat: origin.lat, lng: origin.lon, color: GLOBE_ORIGIN_COLOR, label: origin.label };
  const destinationPoint = {
    lat: destination.lat,
    lng: destination.lon,
    color: GLOBE_DESTINATION_COLOR,
    label: destination.label,
  };

  if (primaryMode === "flight" && originAirport && destinationAirport) {
    const originAirportPoint = {
      lat: originAirport.lat,
      lng: originAirport.lon,
      color: GLOBE_AIRPORT_COLOR,
      label: originAirport.name,
    };
    const destinationAirportPoint = {
      lat: destinationAirport.lat,
      lng: destinationAirport.lon,
      color: GLOBE_AIRPORT_COLOR,
      label: destinationAirport.name,
    };
    return {
      points: [originPoint, originAirportPoint, destinationAirportPoint, destinationPoint],
      arcs: [
        {
          startLat: originPoint.lat,
          startLng: originPoint.lng,
          endLat: originAirportPoint.lat,
          endLng: originAirportPoint.lng,
          color: GLOBE_GROUND_ARC_COLOR,
        },
        {
          startLat: originAirportPoint.lat,
          startLng: originAirportPoint.lng,
          endLat: destinationAirportPoint.lat,
          endLng: destinationAirportPoint.lng,
          color: GLOBE_FLIGHT_ARC_COLOR,
        },
        {
          startLat: destinationAirportPoint.lat,
          startLng: destinationAirportPoint.lng,
          endLat: destinationPoint.lat,
          endLng: destinationPoint.lng,
          color: GLOBE_GROUND_ARC_COLOR,
        },
      ],
    };
  }

  return {
    points: [originPoint, destinationPoint],
    arcs: [
      {
        startLat: originPoint.lat,
        startLng: originPoint.lng,
        endLat: destinationPoint.lat,
        endLng: destinationPoint.lng,
        color: GLOBE_MODE_ARC_COLORS[primaryMode] || GLOBE_GROUND_ARC_COLOR,
      },
    ],
  };
}

// ---- Tree compensation ------------------------------------------------
// Tree-years rounds to one decimal below 10, whole numbers at or above it
// — more decimals would suggest a precision a 4x-variable uptake rate
// doesn't support.
function formatTreeMagnitude(value) {
  return value < 10 ? value.toFixed(1) : String(Math.round(value));
}

// Years-to-absorb is always shown as a plain whole number ("about 9
// years", not "9.3") — people count years that way — capped at "30+"
// beyond the 30-year growth horizon rather than an arbitrary larger one.
function formatAbsorbYears(value) {
  if (value > TREE_HORIZON_YEARS) return "30+";
  return String(Math.round(value));
}

function yearsToAbsorb(kgCo2e, n, k, s) {
  return kgCo2e / (n * k * s);
}

// Decides which of the display's three cases applies (1 tree, 10 trees, or
// "how many trees for the 30-year horizon") and returns everything needed
// to render it — or null below COMPENSATION_MIN_KG, where the figure would
// round to under 1 tree-year and isn't worth showing at all.
function computeTreeCompensation(kgCo2e) {
  if (kgCo2e < COMPENSATION_MIN_KG) return null;

  const treeYears = {
    mid: kgCo2e / TREE_YEARS_K_MID,
    favourable: kgCo2e / TREE_YEARS_K_LOW,
    unfavourable: kgCo2e / TREE_YEARS_K_HIGH,
  };

  const absorbRange = (n) => ({
    mid: yearsToAbsorb(kgCo2e, n, TREE_YEARS_K_MID, TREE_SURVIVAL_MID),
    favourable: yearsToAbsorb(kgCo2e, n, TREE_YEARS_K_LOW, TREE_SURVIVAL_LOW),
    unfavourable: yearsToAbsorb(kgCo2e, n, TREE_YEARS_K_HIGH, TREE_SURVIVAL_HIGH),
  });

  const oneTree = absorbRange(1);
  if (oneTree.mid <= TREE_HORIZON_YEARS) {
    return { treeYears, mode: "fixed", trees: 1, years: oneTree };
  }

  const tenTrees = absorbRange(10);
  if (tenTrees.mid <= TREE_HORIZON_YEARS) {
    return { treeYears, mode: "fixed", trees: 10, years: tenTrees };
  }

  const treesForHorizon = (k, s) => Math.ceil(kgCo2e / (TREE_HORIZON_YEARS * k * s));
  return {
    treeYears,
    mode: "horizon",
    trees: {
      mid: treesForHorizon(TREE_YEARS_K_MID, TREE_SURVIVAL_MID),
      favourable: treesForHorizon(TREE_YEARS_K_LOW, TREE_SURVIVAL_LOW),
      unfavourable: treesForHorizon(TREE_YEARS_K_HIGH, TREE_SURVIVAL_HIGH),
    },
  };
}

// ---- Wiring -----------------------------------------------------------------
// Guarded so this file can be loaded on another page (e.g. the eval test
// runner) purely for its pure functions above, without needing the actual
// app's form elements to exist.
if (document.getElementById("tripForm")) {
const originInput = setupPlaceSearch("originInput", "originSuggestions");
const destinationInput = setupPlaceSearch("destinationInput", "destinationSuggestions");
const travelersInput = document.getElementById("travelersInput");
const modeSelect = document.getElementById("modeSelect");
const carFuelSelect = document.getElementById("carFuelSelect");
const carFuelField = document.getElementById("carFuelField");
const tripTypeSelect = document.getElementById("tripTypeSelect");

// Car fuel only matters when a car leg is actually in the picture. Ferry
// mode never uses it (even "with a car" ferry travel has its own fixed
// per-passenger factor), and Train mode never has a car leg at all.
// Before calculating, this is a guess from the selected mode alone; once a
// result comes back, setCarFuelVisibility is called again with the real
// answer — e.g. Auto mode resolving to Train, or a ferry-only crossing with
// no land portion at all.
function setCarFuelVisibility(hasCar) {
  carFuelField.hidden = !hasCar;
}

modeSelect.addEventListener("change", () => {
  setCarFuelVisibility(modeSelect.value !== "train" && modeSelect.value !== "ferry");
});
const errorBox = document.getElementById("errorBox");
const results = document.getElementById("results");
const resultsWarning = document.getElementById("resultsWarning");
const resultsSummary = document.getElementById("resultsSummary");
const legsList = document.getElementById("legsList");
const resultsTotal = document.getElementById("resultsTotal");
const resultsNote = document.getElementById("resultsNote");
const resultsAlt = document.getElementById("resultsAlt");
const shortTripOptions = document.getElementById("shortTripOptions");
const shortTripList = document.getElementById("shortTripList");

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
  results.hidden = true;
}

function hideError() {
  errorBox.hidden = true;
}

function setWarning(warning) {
  if (!warning) {
    resultsWarning.hidden = true;
    return;
  }
  resultsWarning.textContent = warning.text;
  resultsWarning.classList.toggle("info", warning.level === "info");
  resultsWarning.hidden = false;
}

// Rounded to whole kilograms — decimals would suggest a precision this
// estimate-based model doesn't have.
function formatKg(kg) {
  if (kg >= 1000) return `${(kg / 1000).toFixed(2)} t CO2e`;
  return `${Math.round(kg)} kg CO2e`;
}

// Renders the tree-years / years-to-absorb block, or clears it entirely
// below COMPENSATION_MIN_KG. Wording deliberately avoids "compensated" or
// "climate neutral" — the emission happens in hours, the uptake in years.
function renderTreeCompensation(container, kgCo2e, isPerPerson) {
  const result = computeTreeCompensation(kgCo2e);
  container.innerHTML = "";
  container.hidden = !result;
  if (!result) return;

  const basisLabel = isPerPerson ? "per person" : "total";

  const yearsLine =
    result.mode === "fixed"
      ? `🌳 Plant ${result.trees} tree${result.trees > 1 ? "s" : ""} today and this trip is absorbed in about ${formatAbsorbYears(
          result.years.mid
        )} years <span class="tree-range">(${formatAbsorbYears(result.years.favourable)}–${formatAbsorbYears(
          result.years.unfavourable
        )})</span>.`
      : `🌳 It takes about ${result.trees.mid} trees <span class="tree-range">(${result.trees.favourable}–${result.trees.unfavourable})</span> growing for ${TREE_HORIZON_YEARS} years to absorb this trip.`;

  const block = document.createElement("div");
  block.className = "tree-compensation";
  block.innerHTML = `
    <p class="tree-years-line">
      ≈ <strong>${formatTreeMagnitude(result.treeYears.mid)} tree-years</strong>
      <span class="tree-range">(${formatTreeMagnitude(result.treeYears.favourable)}–${formatTreeMagnitude(
    result.treeYears.unfavourable
  )})</span>
      <span class="tree-basis">${basisLabel}</span>
      <span class="info-tip" tabindex="0"
        >i<span class="tooltip-bubble"
          >Young trees absorb less in their first years, so the central time is a bit optimistic. Stored carbon
          only counts while the trees stand — experts say forest carbon needs roughly 100 years of permanence to
          really count. These figures illustrate scale only; they're not a certified offset.</span
        ></span
      >
    </p>
    <p class="tree-absorb-line">${yearsLine}</p>
  `;
  container.appendChild(block);
}

const calculateBtn = document.getElementById("calculateBtn");

document.getElementById("tripForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  hideError();

  const origin = originInput.selectedPlace;
  const destination = destinationInput.selectedPlace;
  const travelers = parseInt(travelersInput.value, 10);

  if (!origin) {
    showError("Please pick an origin from the search suggestions.");
    return;
  }
  if (!destination) {
    showError("Please pick a destination from the search suggestions.");
    return;
  }
  if (!Number.isInteger(travelers) || travelers < 1) {
    showError("Number of travelers must be a whole number of at least 1.");
    return;
  }

  const straightLineKm = haversineKm(origin.lat, origin.lon, destination.lat, destination.lon);
  if (straightLineKm < 1) {
    showError("Origin and destination are too close together — pick two different places.");
    return;
  }

  const originalBtnText = calculateBtn.textContent;
  calculateBtn.disabled = true;
  calculateBtn.textContent = "Calculating…";

  const tripMultiplier = tripTypeSelect.value === "round" ? 2 : 1;
  const carFuelInfo = resolveCarFuelInfo(carFuelSelect.value);
  const isInternationalTrain = isInternationalTrip(origin, destination);
  let groundInfo = { km: null, carKm: null, ferryKm: null, source: "unavailable" };
  let primaryMode, legs, originTransfer, destinationTransfer, airportLookupFailed, originAirport, destinationAirport;
  try {
    groundInfo = await resolveGroundDistance(origin, destination, straightLineKm);

    ({ primaryMode, legs, originTransfer, destinationTransfer, airportLookupFailed, originAirport, destinationAirport } =
      await buildTripLegs(
        origin,
        destination,
        groundInfo,
        straightLineKm,
        travelers,
        modeSelect.value,
        carFuelInfo,
        tripMultiplier
      ));
  } finally {
    calculateBtn.disabled = false;
    calculateBtn.textContent = originalBtnText;
  }

  const totalKg = legs.reduce((sum, leg) => sum + leg.totalKg, 0);
  const perPersonKg = totalKg / travelers;

  const hasFerryCrossing = legs.some((leg) => leg.mode === "Ferry");
  setWarning(
    feasibilityWarning(
      primaryMode,
      groundInfo.km,
      groundInfo.source,
      straightLineKm,
      originTransfer,
      destinationTransfer,
      airportLookupFailed,
      hasFerryCrossing
    )
  );

  const groundKmUsed = groundInfo.km != null ? groundInfo.km : straightLineKm;
  let distanceLabel;
  if (primaryMode === "flight") {
    distanceLabel = `${straightLineKm.toFixed(0)} km direct distance`;
  } else if (primaryMode === "ferry") {
    distanceLabel = `${(straightLineKm * FERRY_DETOUR_FACTOR).toFixed(0)} km by ferry (${straightLineKm.toFixed(
      0
    )} km direct)`;
  } else {
    // The "incl. ferry" note only makes sense when the ferry portion is
    // actually split into its own leg below, i.e. for car mode — not train,
    // where the whole distance is costed as rail regardless of what OSRM's
    // car-routing graph happened to use to get there.
    const noteFerry = primaryMode === "car" && groundInfo.ferryKm > 1;
    distanceLabel = `${groundKmUsed.toFixed(0)} km by road${noteFerry ? " (incl. ferry)" : ""} (${straightLineKm.toFixed(
      0
    )} km direct)`;
  }

  resultsSummary.textContent = `${origin.label} → ${destination.label} · ${travelers} traveler${
    travelers > 1 ? "s" : ""
  } · ${distanceLabel} · ${tripMultiplier === 2 ? "round trip" : "one-way"}`;

  legsList.innerHTML = "";
  legs.forEach((leg) => {
    const li = document.createElement("li");
    li.className = "leg-item";
    // (v2) Non-CO2 share for flights, shown separately rather than folded
    // silently into the total — it can drive over a third of the result.
    const nonCo2Line =
      leg.nonCo2Kg != null
        ? `<div class="leg-sub">of which ${formatKg(leg.nonCo2Kg)} are non-CO2 effects (contrails, NOx)</div>`
        : "";
    li.innerHTML = `
      <div class="leg-icon">${leg.icon}</div>
      <div class="leg-info">
        <div class="leg-mode">${leg.mode}</div>
        <div class="leg-detail">${leg.detail}</div>
        ${nonCo2Line}
      </div>
      <div class="leg-value">${formatKg(leg.totalKg)}</div>
    `;
    legsList.appendChild(li);
  });

  // (v2) Short-trip modes: walking/cycling, bus and local train next to car.
  const shortTripLegs = buildShortTripOptions(
    groundInfo.km,
    straightLineKm,
    travelers,
    isInternationalTrain,
    tripMultiplier
  );
  shortTripList.innerHTML = "";
  shortTripLegs.forEach((leg) => {
    const li = document.createElement("li");
    li.className = "leg-item";
    li.innerHTML = `
      <div class="leg-icon">${leg.icon}</div>
      <div class="leg-info">
        <div class="leg-mode">${leg.mode}</div>
        <div class="leg-detail">${leg.detail}</div>
      </div>
      <div class="leg-value">${formatKg(leg.totalKg)}</div>
    `;
    shortTripList.appendChild(li);
  });
  shortTripOptions.hidden = shortTripLegs.length === 0;

  resultsTotal.innerHTML = `
    <span>Total footprint<span class="per-person">${formatKg(perPersonKg)} per person</span></span>
    <span>${formatKg(totalKg)}</span>
  `;

  renderTreeCompensation(resultsNote, perPersonKg, true);

  const alternative = findGreenerAlternative(
    primaryMode,
    totalKg,
    groundInfo.km,
    travelers,
    carFuelInfo,
    isInternationalTrain,
    tripMultiplier
  );
  if (alternative) {
    const pct = Math.round(alternative.savingsPct * 100);
    resultsAlt.textContent = `💡 ${MODE_LABELS[alternative.mode]} instead of ${MODE_LABELS[
      primaryMode
    ].toLowerCase()} would cut this trip's footprint by about ${pct}% (${formatKg(
      alternative.totalKg
    )} instead of ${formatKg(totalKg)}).`;
    resultsAlt.hidden = false;
  } else {
    resultsAlt.hidden = true;
  }

  setCarFuelVisibility(legs.some((leg) => leg.mode.startsWith("Car")));

  // Shown before plotting: the map box is embedded in #results, so it only
  // has a real size (and the pixel map can project points onto it) once
  // this section is actually visible.
  results.hidden = false;

  if (window.plotItinerary) {
    window.plotItinerary(buildGlobeData(origin, destination, primaryMode, originAirport, destinationAirport));
  }
});
} // if (document.getElementById("tripForm"))
