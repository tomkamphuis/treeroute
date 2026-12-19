// ---- Emission model (kg CO2e, WTW) -------------------------------------------
// Source: CO2emissiefactoren.nl, NL factor list 2026 (car, train, flight —
// well-to-wheel; flight figures already include non-CO2 effects via that
// list's own 0.7 uplift on direct CO2, so no separate radiative-forcing
// multiplier is applied here). Ferry uses DEFRA instead, per that same
// advice — the NL list's own ferry figure is flagged by its source as very
// uncertain (~60x higher than DEFRA's). One source, one system boundary,
// visible assumptions, deliberately favoring consistency over false
// precision — see "App-advies: CO2-rekenmodel per reis".
import { countLabel } from "./format.js";
import { distanceBetween } from "./geo.js";
import { assertCoordinates, assertNonNegativeNumber, assertPositiveInteger } from "./validate.js";

// Car: per VEHICLE-km, by fuel. "Unknown/average" is the default when the
// user hasn't said what they drive — it has the biggest effect on the car
// result of anything in this model. Electric uses a flat NL grid-average
// figure by deliberate choice, not a per-trip/per-country lookup: the model
// favors one consistent number over implying a precision (knowing exactly
// where a given EV is charged) the app has no way to actually know.
export const CAR_FUEL_FACTORS = {
  unknown: { label: "unknown / average", kgPerKm: 0.19 },
  petrol: { label: "petrol", kgPerKm: 0.196 },
  diesel: { label: "diesel", kgPerKm: 0.224 },
  lpg: { label: "LPG", kgPerKm: 0.184 },
  cng: { label: "CNG", kgPerKm: 0.202 },
  phev: { label: "plug-in hybrid", kgPerKm: 0.18 },
  electric: { label: "electric, NL grid avg.", kgPerKm: 0.056 },
  hydrogen: { label: "hydrogen (grey)", kgPerKm: 0.126 },
};
export const DEFAULT_CAR_FUEL = "unknown";
export const CAR_SEATS_PER_VEHICLE = 5; // one car per 5 travelers, beyond that another car

// Train: per PASSENGER-km. International (crossing a border) is lower than
// domestic because international intercity/high-speed services are more
// consistently electrified than a national network's full mix (including
// regional diesel lines) — the model only distinguishes these two cases,
// not actual traction type per leg.
export const TRAIN_DOMESTIC_KG_PER_PAX_KM = 0.03;
export const TRAIN_INTERNATIONAL_KG_PER_PAX_KM = 0.024;

// Bus: per PASSENGER-km, average fleet, fuel unknown. City/regional
// buses — stop-start, often far from full.
export const BUS_KG_PER_PAX_KM = 0.104;
// Coach (touringcar / long-distance bus), diesel: per PASSENGER-km, same
// NL list (2026, well-to-wheel). Motorway driving with high occupancy makes
// it far cleaner per passenger than a city bus — and slightly cleaner than
// the train.
export const COACH_KG_PER_PAX_KM = 0.019;
// A bus trip longer than this (one way, whole route) is taken by coach.
export const COACH_MIN_KM = 100;

// Flight: per PASSENGER-km, by distance class on the great-circle distance
// itself (not the detour-inflated one) — short-haul is disproportionately
// worse per km because takeoff/landing dominate a short flight. 1.08
// converts great-circle to a realistic flown distance. There's no fixed
// minimum distance — a flight is shown whenever a scheduled flight is found
// to exist (both ends have a nearby airport with real scheduled service).
//
// ttwKgPerPaxKm is the TTW ("tank-to-wheel"/combustion) portion of each
// band's factor; 0.7/1.7 is the non-CO2 uplift (contrails, NOx etc.)
// already baked into the Dutch list's WTW figure, backed out again only to
// display the non-CO2 share separately.
export const FLIGHT_BANDS = [
  { maxKm: 700, kgPerPaxKm: 0.234, ttwKgPerPaxKm: 0.202 }, // short-haul: < 700 km
  { maxKm: 2500, kgPerPaxKm: 0.172, ttwKgPerPaxKm: 0.152 }, // medium: 700–2500 km
  { maxKm: Infinity, kgPerPaxKm: 0.157, ttwKgPerPaxKm: 0.14 }, // long-haul: > 2500 km
];
export const FLIGHT_DETOUR_FACTOR = 1.08;
export const NON_CO2_SHARE_OF_TTW = 0.7 / 1.7;

// Ferry: per PASSENGER-km — unlike car, this is never shared across a
// vehicle's occupants ("elke inzittende telt; niet delen" — every occupant
// counts, not divided). Two DEFRA-based variants: traveling with a car
// aboard vs. as a foot passenger (e.g. arriving by train/bus).
export const FERRY_CAR_KG_PER_PAX_KM = 0.158;
export const FERRY_FOOT_KG_PER_PAX_KM = 0.023;
// For a manually-chosen ferry crossing, straight-line distance (with a
// modest detour factor for coastlines/port approaches) is the right basis —
// not a road-routed distance, which may reflect a completely different,
// land-based path (e.g. via the Channel Tunnel) that has nothing to do with
// the direct sea crossing being asked about.
export const FERRY_DETOUR_FACTOR = 1.15;

// Resolves the kg CO2e/vehicle-km factor and display label for the chosen
// car fuel type — a flat table lookup; see CAR_FUEL_FACTORS for why
// "electric" isn't computed per trip/country. Unknown keys fall back to the
// average.
/**
 * @param {string} [carFuelKey]
 * @returns {CarFuelInfo}
 */
export function resolveCarFuelInfo(carFuelKey) {
  const fuel =
    carFuelKey != null && Object.hasOwn(CAR_FUEL_FACTORS, carFuelKey)
      ? CAR_FUEL_FACTORS[carFuelKey]
      : CAR_FUEL_FACTORS[DEFAULT_CAR_FUEL];
  return { kgPerKm: fuel.kgPerKm, label: fuel.label };
}

function travelersText(travelers) {
  return countLabel(travelers, "traveler");
}

// Car: per vehicle-km, shared by up to CAR_SEATS_PER_VEHICLE travelers.
/** @typedef {import("./types.js").Leg} Leg */
/** @typedef {import("./types.js").CarFuelInfo} CarFuelInfo */
/** @typedef {import("./types.js").GroundInfo} GroundInfo */
/** @typedef {import("./types.js").Point} Point */
/**
 * @param {string} label
 * @param {number} distanceKm
 * @param {number} travelers
 * @param {CarFuelInfo} [carFuelInfo]
 * @returns {Leg}
 */
export function carLeg(label, distanceKm, travelers, carFuelInfo = resolveCarFuelInfo(DEFAULT_CAR_FUEL)) {
  assertNonNegativeNumber(distanceKm, "distanceKm");
  assertPositiveInteger(travelers, "travelers");
  const numCars = Math.ceil(travelers / CAR_SEATS_PER_VEHICLE);
  return {
    icon: "🚗",
    mode: label,
    distanceKm,
    detail: `${carFuelInfo.kgPerKm.toFixed(3)} kg CO2e/vehicle-km (${carFuelInfo.label}) × ${distanceKm.toFixed(
      0,
    )} km × ${countLabel(numCars, "car")}`,
    totalKg: carFuelInfo.kgPerKm * distanceKm * numCars,
  };
}

// Ferry: per passenger-km, never shared across a car's occupants (unlike
// carLeg) — every traveler's share counts in full, car or no car.
/**
 * @param {number} distanceKm
 * @param {number} travelers
 * @param {"car" | "foot" | string} [variant]
 * @returns {Leg}
 */
export function ferryLeg(distanceKm, travelers, variant = "car") {
  assertNonNegativeNumber(distanceKm, "distanceKm");
  assertPositiveInteger(travelers, "travelers");
  if (variant !== "car" && variant !== "foot") throw new RangeError(`unknown ferry variant: ${variant}`);
  const isCarFerry = variant === "car";
  const factor = isCarFerry ? FERRY_CAR_KG_PER_PAX_KM : FERRY_FOOT_KG_PER_PAX_KM;
  return {
    icon: "⛴️",
    mode: "Ferry",
    distanceKm,
    detail: `${factor} kg CO2e/passenger-km (${
      isCarFerry ? "passenger with car" : "foot passenger"
    }) × ${distanceKm.toFixed(0)} km × ${travelersText(travelers)}`,
    totalKg: factor * distanceKm * travelers,
  };
}

// Train: domestic vs. international rate — see the constants' comment for
// why these two bands, not actual per-leg traction type.
/**
 * @param {number} distanceKm
 * @param {number} travelers
 * @param {boolean} [isInternational]
 * @returns {Leg}
 */
export function trainLeg(distanceKm, travelers, isInternational) {
  assertNonNegativeNumber(distanceKm, "distanceKm");
  assertPositiveInteger(travelers, "travelers");
  const factor = isInternational ? TRAIN_INTERNATIONAL_KG_PER_PAX_KM : TRAIN_DOMESTIC_KG_PER_PAX_KM;
  return {
    icon: "🚆",
    mode: "Train",
    distanceKm,
    detail: `${factor} kg CO2e/passenger-km (${
      isInternational ? "international" : "domestic"
    }) × ${distanceKm.toFixed(0)} km × ${travelersText(travelers)}`,
    totalKg: factor * distanceKm * travelers,
  };
}

export function busLeg(distanceKm, travelers) {
  assertNonNegativeNumber(distanceKm, "distanceKm");
  assertPositiveInteger(travelers, "travelers");
  return {
    icon: "🚌",
    mode: "Bus",
    distanceKm,
    detail: `${BUS_KG_PER_PAX_KM} kg CO2e/passenger-km (average, fuel unknown) × ${distanceKm.toFixed(
      0,
    )} km × ${travelersText(travelers)}`,
    totalKg: BUS_KG_PER_PAX_KM * distanceKm * travelers,
  };
}

export function coachLeg(distanceKm, travelers) {
  assertNonNegativeNumber(distanceKm, "distanceKm");
  assertPositiveInteger(travelers, "travelers");
  return {
    icon: "🚌",
    mode: "Coach",
    distanceKm,
    detail: `${COACH_KG_PER_PAX_KM} kg CO2e/passenger-km (coach) × ${distanceKm.toFixed(0)} km × ${travelersText(
      travelers,
    )}`,
    totalKg: COACH_KG_PER_PAX_KM * distanceKm * travelers,
  };
}

// The bus leg for a trip of `tripKm` (the whole one-way route): a coach
// for long distances, a city/regional bus otherwise. `distanceKm` can be
// shorter than the trip when a ferry crossing is split off.
/**
 * @param {number} distanceKm
 * @param {number} travelers
 * @param {number} [tripKm]
 * @returns {Leg}
 */
export function busTripLeg(distanceKm, travelers, tripKm = distanceKm) {
  return tripKm > COACH_MIN_KM ? coachLeg(distanceKm, travelers) : busLeg(distanceKm, travelers);
}

// Walking/cycling is 0 kg in the use phase (a regular bicycle; e-bikes
// aren't modeled).
export function walkBikeLeg(distanceKm) {
  assertNonNegativeNumber(distanceKm, "distanceKm");
  return {
    icon: "🚶",
    mode: "Walking / cycling",
    distanceKm,
    detail: `0 kg CO2e in the use phase (regular bicycle; e-bikes not modeled) × ${distanceKm.toFixed(0)} km`,
    totalKg: 0,
  };
}

// The distance band a great-circle flight distance falls in.
export function flightBand(greatCircleKm) {
  assertNonNegativeNumber(greatCircleKm, "greatCircleKm");
  // The short band's upper bound is exclusive, the medium band's inclusive
  // (exactly 2500 km is still medium), matching the source's band wording.
  if (greatCircleKm < FLIGHT_BANDS[0].maxKm) return FLIGHT_BANDS[0];
  if (greatCircleKm <= FLIGHT_BANDS[1].maxKm) return FLIGHT_BANDS[1];
  return FLIGHT_BANDS[2];
}

// Flight distance is measured between the two actual points given — airport
// to airport when both are known, or city to city as a fallback.
/**
 * @param {Point & { code?: string | null }} originPoint
 * @param {Point & { code?: string | null }} destinationPoint
 * @param {number} travelers
 * @returns {Leg}
 */
export function flightLeg(originPoint, destinationPoint, travelers) {
  assertCoordinates(originPoint, "originPoint");
  assertCoordinates(destinationPoint, "destinationPoint");
  assertPositiveInteger(travelers, "travelers");
  const greatCircleKm = distanceBetween(originPoint, destinationPoint);
  const flightKm = greatCircleKm * FLIGHT_DETOUR_FACTOR;
  const band = flightBand(greatCircleKm);
  const routeTag = originPoint.code && destinationPoint.code ? `${originPoint.code}→${destinationPoint.code}, ` : "";
  return {
    icon: "✈️",
    mode: "Flight",
    distanceKm: flightKm,
    detail: `${band.kgPerPaxKm} kg CO2e/passenger-km × ${flightKm.toFixed(
      0,
    )} km (${routeTag}incl. routing) × ${travelersText(travelers)}`,
    totalKg: band.kgPerPaxKm * flightKm * travelers,
    // Shown separately, not added on top — it's already part of totalKg.
    nonCo2Kg: band.ttwKgPerPaxKm * NON_CO2_SHARE_OF_TTW * flightKm * travelers,
  };
}

// A round trip means every leg is actually traveled twice (there and back),
// so its distance and footprint double — but the detail text is kept
// traceable to what was multiplied, rather than silently baking it in.
/**
 * @param {Leg} leg
 * @param {number} multiplier
 * @returns {Leg}
 */
export function applyTripMultiplier(leg, multiplier) {
  assertPositiveInteger(multiplier, "multiplier");
  if (multiplier === 1) return leg;
  return {
    ...leg,
    distanceKm: leg.distanceKm * multiplier,
    totalKg: leg.totalKg * multiplier,
    nonCo2Kg: leg.nonCo2Kg != null ? leg.nonCo2Kg * multiplier : leg.nonCo2Kg,
    detail: `${leg.detail} × ${multiplier} (round trip)`,
  };
}

// Whether two places are in different countries — used to pick the train
// rate. Defaults to domestic (the more common case, and the model's own
// "unknown" default) when a country code is missing for either place.
export function isInternationalTrip(origin, destination) {
  return Boolean(origin.countryCode && destination.countryCode && origin.countryCode !== destination.countryCode);
}

// Splits a routed ground distance into a land leg (car or train) + Ferry
// when the route included a ferry/vehicle-shuttle segment, otherwise just
// the one land leg. A car ferry carries the car itself (per-passenger
// factor, no car-sharing discount); a ferry reached by train is a foot
// passenger instead.
export function groundModeLegs({ groundInfo, straightLineKm, travelers, mode, carFuelInfo, isInternationalTrain }) {
  if (mode !== "car" && mode !== "train" && mode !== "bus") {
    throw new RangeError(`groundModeLegs needs mode car, train or bus, got ${mode}`);
  }
  const isCar = mode === "car";
  const tripKm = groundInfo.km ?? straightLineKm;
  const landLeg = (km) => {
    if (isCar) return carLeg("Car", km, travelers, carFuelInfo);
    if (mode === "bus") return busTripLeg(km, travelers, tripKm);
    return trainLeg(km, travelers, isInternationalTrain);
  };

  const carKm = groundInfo.carKm ?? 0;
  const shuttleKm = groundInfo.shuttleKm || 0;
  const routedFerryKm = groundInfo.ferryKm || 0;
  // For a car, every "ferry"-tagged segment is a real leg — a car genuinely
  // boards a vehicle shuttle like the Channel Tunnel's Le Shuttle. For a
  // train, that same tunnel crossing is just more rail (a passenger train
  // takes Eurostar through the adjacent tunnel, no separate boarding) — so
  // only a real sea ferry (the non-shuttle remainder) is split out here.
  // A coach is costed like the train: its passengers' share of a tunnel
  // shuttle is negligible next to the road, and on a sea ferry each one
  // counts as a foot passenger (the coach itself is shared by dozens).
  const ferryKm = isCar ? routedFerryKm : routedFerryKm - shuttleKm;
  const landKm = isCar ? carKm : carKm + shuttleKm;

  if (ferryKm > 1) {
    const legs = landKm > 1 ? [landLeg(landKm)] : [];
    legs.push(ferryLeg(ferryKm, travelers, isCar ? "car" : "foot"));
    return legs;
  }
  return [landLeg(groundInfo.km != null ? landKm + ferryKm : straightLineKm)];
}

/**
 * @param {Leg[]} legs
 * @returns {number}
 */
export function sumKg(legs) {
  return legs.reduce((sum, leg) => sum + leg.totalKg, 0);
}
