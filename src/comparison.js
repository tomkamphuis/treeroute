// ---- Alternatives -------------------------------------------------------------
import { applyTripMultiplier, busLeg, busTripLeg, carLeg, trainLeg, walkBikeLeg } from "./emissions.js";

// Beyond these distances the mode is no longer a realistic option, so it's
// left out of the comparison (and flagged when chosen anyway).
export const CAR_FEASIBLE_MAX_KM = 1500;
export const TRAIN_FEASIBLE_MAX_KM = 2500;
// Long-distance coaches run overnight routes of well over a day's drive.
export const BUS_FEASIBLE_MAX_KM = 2000;

// Only surface an alternative if it actually saves a meaningful amount.
export const ALT_MIN_SAVINGS_PCT = 0.15;

// Below SHORT_TRIP_MAX_KM, walking/cycling, bus and local train are
// genuinely competing options, not just "the car" — so they're shown
// alongside it. Walking/cycling is only listed up to the shorter
// WALK_MAX_KM, beyond which it stops being a realistic alternative.
export const SHORT_TRIP_MAX_KM = 15;
export const WALK_MAX_KM = 5;

// Total footprint for each ground mode, covering the whole trip, so the
// chosen trip can be compared against its alternatives. A mode is left out
// when there's no realistic road distance for it or the distance makes it
// impractical. Flight isn't included here: at any distance where car/train
// are feasible (≤2500 km), flying never comes out meaningfully greener once
// airport transfers are counted, so it's not worth comparing against.
/** @typedef {import("./types.js").CarFuelInfo} CarFuelInfo */
/** @typedef {import("./types.js").Leg} Leg */
/** @typedef {import("./types.js").Alternative} Alternative */

/**
 * @typedef {object} ScenarioInput
 * @property {number | null} groundKm
 * @property {number} travelers
 * @property {CarFuelInfo} carFuelInfo
 * @property {boolean} isInternationalTrain
 * @property {number} tripMultiplier
 */

/**
 * @param {ScenarioInput} input
 * @returns {{ car?: number, train?: number, bus?: number }}
 */
export function scenarioTotals({ groundKm, travelers, carFuelInfo, isInternationalTrain, tripMultiplier }) {
  const scenarios = {};
  if (groundKm == null) return scenarios;
  if (groundKm <= CAR_FEASIBLE_MAX_KM) {
    scenarios.car = carLeg("Car", groundKm, travelers, carFuelInfo).totalKg * tripMultiplier;
  }
  if (groundKm <= TRAIN_FEASIBLE_MAX_KM) {
    scenarios.train = trainLeg(groundKm, travelers, isInternationalTrain).totalKg * tripMultiplier;
  }
  if (groundKm <= BUS_FEASIBLE_MAX_KM) {
    scenarios.bus = busTripLeg(groundKm, travelers).totalKg * tripMultiplier;
  }
  return scenarios;
}

// Picks the lowest-emission alternative to the chosen mode, if it would
// save at least ALT_MIN_SAVINGS_PCT compared to the primary total.
/**
 * @param {ScenarioInput & { primaryMode: string, primaryTotalKg: number }} input
 * @returns {Alternative | null}
 */
export function findGreenerAlternative({ primaryMode, primaryTotalKg, ...scenarioInput }) {
  if (!(primaryTotalKg > 0)) return null; // nothing to save on a zero footprint
  /** @type {{ mode: string, totalKg: number } | null} */
  let best = null;
  for (const [mode, totalKg] of Object.entries(scenarioTotals(scenarioInput))) {
    if (mode !== primaryMode && totalKg < (best ? best.totalKg : primaryTotalKg)) best = { mode, totalKg };
  }
  if (!best) return null;
  const savingsPct = (primaryTotalKg - best.totalKg) / primaryTotalKg;
  return savingsPct < ALT_MIN_SAVINGS_PCT ? null : { ...best, savingsPct };
}

// On a short trip, walking/cycling, bus and local train are genuine
// alternatives worth showing next to the car — not just the one picked
// "primary" mode. Returns legs sorted lowest-footprint first, or [] when
// the trip is too long for this to apply (uses the same ground distance as
// the rest of the trip, falling back to straight-line when no road route
// was found).
/**
 * @param {Omit<ScenarioInput, "carFuelInfo"> & { straightLineKm: number }} input
 * @returns {Leg[]}
 */
export function buildShortTripOptions({ groundKm, straightLineKm, travelers, isInternationalTrain, tripMultiplier }) {
  const distanceKm = groundKm ?? straightLineKm;
  if (distanceKm > SHORT_TRIP_MAX_KM) return [];

  const legs = [];
  if (distanceKm <= WALK_MAX_KM) legs.push(walkBikeLeg(distanceKm));
  legs.push(busLeg(distanceKm, travelers));
  legs.push({ ...trainLeg(distanceKm, travelers, isInternationalTrain), mode: "Local train" });

  return legs.map((leg) => applyTripMultiplier(leg, tripMultiplier)).sort((a, b) => a.totalKg - b.totalKg);
}
