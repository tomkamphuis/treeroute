// ---- Trip calculation -------------------------------------------------------
// The whole pipeline for one submission — shared by the app and the evals,
// so they can never drift apart.
import { findNearestAirport } from "./airports.js";
import { buildShortTripOptions, findGreenerAlternative } from "./comparison.js";
import {
  FERRY_DETOUR_FACTOR,
  applyTripMultiplier,
  carLeg,
  ferryLeg,
  flightLeg,
  groundModeLegs,
  isInternationalTrip,
  resolveCarFuelInfo,
  sumKg,
} from "./emissions.js";
import { distanceBetween } from "./geo.js";
import { resolveGroundDistance } from "./routing.js";
import { assertCoordinates, assertPositiveInteger } from "./validate.js";
import { feasibilityWarning } from "./warnings.js";

// Trip-shape thresholds for Auto mode: below this, go by car; below the
// next one, by train; beyond that, fly (with short car legs to/from each
// city's own airport).
/** @typedef {import("./types.js").TripInput} TripInput */
/** @typedef {import("./types.js").Trip} Trip */
/** @typedef {import("./types.js").Place} Place */
/** @typedef {import("./types.js").Airport} Airport */
/** @typedef {import("./types.js").Leg} Leg */
/** @typedef {import("./types.js").GroundInfo} GroundInfo */
/** @typedef {import("./types.js").CarFuelInfo} CarFuelInfo */
/** @typedef {import("./types.js").Point} Point */

export const CAR_DIRECT_MAX_KM = 300;
export const TRAIN_DIRECT_MAX_KM = 1000;
// Auto never picks the bus; it's offered as a choice and as a greener
// alternative (see findGreenerAlternative).
export const MODES = ["car", "train", "bus", "ferry", "flight"];
export const TRIP_MULTIPLIERS = { oneway: 1, round: 2 };
// Two places closer than this are effectively the same place.
export const MIN_TRIP_KM = 1;

// Picks the mode for Auto, from the one-way ground distance (null when no
// road route exists, which means flying).
export function chooseAutoMode(groundKm) {
  if (groundKm != null && groundKm <= CAR_DIRECT_MAX_KM) return "car";
  if (groundKm != null && groundKm <= TRAIN_DIRECT_MAX_KM) return "train";
  return "flight";
}

function isAuto(modeOverride) {
  return !modeOverride || modeOverride === "auto";
}

export function assertKnownMode(modeOverride) {
  if (!isAuto(modeOverride) && !MODES.includes(modeOverride)) {
    throw new RangeError(`unknown transport mode: ${modeOverride}`);
  }
  return modeOverride;
}

export function resolvePrimaryMode(modeOverride, groundKm) {
  return isAuto(assertKnownMode(modeOverride)) ? chooseAutoMode(groundKm) : modeOverride;
}

export function tripMultiplierFor(tripType) {
  if (!Object.hasOwn(TRIP_MULTIPLIERS, tripType)) throw new RangeError(`unknown trip type: ${tripType}`);
  return TRIP_MULTIPLIERS[tripType];
}

// Real driving distance between a point (city or airport) and another,
// via the same routing API used for city-to-city legs.
export function pointToPointDistance(pointA, pointB) {
  return resolveGroundDistance(pointA, pointB, distanceBetween(pointA, pointB));
}

/**
 * The legs of a trip, plus the airport details a flight adds (null for
 * ground modes).
 * @typedef {object} FlightLegs
 * @property {Leg[]} legs
 * @property {GroundInfo | null} originTransfer
 * @property {GroundInfo | null} destinationTransfer
 * @property {boolean} airportLookupFailed
 * @property {Airport | null} originAirport
 * @property {Airport | null} destinationAirport
 */

// Flight between the nearest real airports, with car legs to and from them.
// Falls back to a direct city-to-city flight when an airport can't be found.
/**
 * @param {Point} origin
 * @param {Point} destination
 * @param {number} travelers
 * @param {CarFuelInfo} carFuelInfo
 * @returns {Promise<FlightLegs>}
 */
export async function buildFlightLegs(origin, destination, travelers, carFuelInfo) {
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
  const originKm = originTransfer.km ?? distanceBetween(origin, originAirport);
  const destinationKm = destinationTransfer.km ?? distanceBetween(destinationAirport, destination);

  return {
    legs: [
      carLeg(`Car to ${originAirport.name}`, originKm, travelers, carFuelInfo),
      flightLeg(originAirport, destinationAirport, travelers),
      carLeg(`Car from ${destinationAirport.name}`, destinationKm, travelers, carFuelInfo),
    ],
    originTransfer,
    destinationTransfer,
    airportLookupFailed: false,
    originAirport,
    destinationAirport,
  };
}

// groundInfo.km may be null (no realistic road route, or too far to have
// bothered checking); straightLineKm is always available. tripMultiplier is
// applied to the finished legs, never to the distance used to decide which
// mode is realistic (that's a one-way question).
export async function buildTripLegs({
  origin,
  destination,
  groundInfo,
  straightLineKm,
  travelers,
  modeOverride,
  carFuelInfo,
  tripMultiplier,
}) {
  const primaryMode = resolvePrimaryMode(modeOverride, groundInfo.km);
  /** @type {FlightLegs} */
  let result;
  if (primaryMode === "flight") {
    result = await buildFlightLegs(origin, destination, travelers, carFuelInfo);
  } else {
    const legs =
      primaryMode === "ferry"
        ? [ferryLeg(straightLineKm * FERRY_DETOUR_FACTOR, travelers, "car")]
        : groundModeLegs({
            groundInfo,
            straightLineKm,
            travelers,
            mode: primaryMode,
            carFuelInfo,
            isInternationalTrain: isInternationalTrip(origin, destination),
          });
    result = {
      legs,
      originTransfer: null,
      destinationTransfer: null,
      airportLookupFailed: false,
      originAirport: null,
      destinationAirport: null,
    };
  }

  return { ...result, primaryMode, legs: result.legs.map((leg) => applyTripMultiplier(leg, tripMultiplier)) };
}

// Validates what the user entered. Returns an error message, or null when
// the input can be calculated.
/**
 * @param {Pick<TripInput, "origin" | "destination" | "travelers">} input
 * @returns {string | null}
 */
export function validateTripInput({ origin, destination, travelers }) {
  if (!origin) return "Please pick an origin from the search suggestions.";
  if (!destination) return "Please pick a destination from the search suggestions.";
  if (!Number.isInteger(travelers) || travelers < 1) return "Number of travelers must be a whole number of at least 1.";
  if (distanceBetween(origin, destination) < MIN_TRIP_KM) {
    return "Origin and destination are too close together — pick two different places.";
  }
  return null;
}

// Runs the full calculation for one trip. Throws on invalid input (callers
// should run validateTripInput first to show a friendly message).
/**
 * @param {TripInput} input
 * @returns {Promise<Trip>}
 */
export async function calculateTrip({ origin, destination, travelers, mode = "auto", carFuel, tripType = "oneway" }) {
  assertCoordinates(origin, "origin");
  assertCoordinates(destination, "destination");
  assertPositiveInteger(travelers, "travelers");
  assertKnownMode(mode); // before any network call
  const tripMultiplier = tripMultiplierFor(tripType);
  const carFuelInfo = resolveCarFuelInfo(carFuel);
  const isInternationalTrain = isInternationalTrip(origin, destination);

  const straightLineKm = distanceBetween(origin, destination);
  const groundInfo = await resolveGroundDistance(origin, destination, straightLineKm);
  const trip = await buildTripLegs({
    origin,
    destination,
    groundInfo,
    straightLineKm,
    travelers,
    modeOverride: mode,
    carFuelInfo,
    tripMultiplier,
  });

  const totalKg = sumKg(trip.legs);
  const scenarioInput = { groundKm: groundInfo.km, travelers, carFuelInfo, isInternationalTrain, tripMultiplier };

  return {
    ...trip,
    origin,
    destination,
    travelers,
    tripMultiplier,
    straightLineKm,
    groundInfo,
    isInternationalTrain,
    totalKg,
    perPersonKg: totalKg / travelers,
    warning: feasibilityWarning({
      mode: trip.primaryMode,
      groundKm: groundInfo.km,
      groundSource: groundInfo.source,
      straightLineKm,
      originTransfer: trip.originTransfer,
      destinationTransfer: trip.destinationTransfer,
      airportLookupFailed: trip.airportLookupFailed,
      hasFerryCrossing: trip.legs.some((leg) => leg.mode === "Ferry"),
    }),
    alternative: findGreenerAlternative({ primaryMode: trip.primaryMode, primaryTotalKg: totalKg, ...scenarioInput }),
    shortTripLegs: buildShortTripOptions({ ...scenarioInput, straightLineKm }),
  };
}
