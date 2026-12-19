// ---- Result text ---------------------------------------------------------------
// Pure functions that turn a calculated trip into the sentences shown on the
// results card, kept out of the DOM code so they can be tested directly.
import { FERRY_DETOUR_FACTOR } from "./emissions.js";
import { countLabel, formatKg } from "./format.js";

export const MODE_LABELS = { car: "Driving", train: "The train", bus: "The bus", flight: "Flying", ferry: "The ferry" };

// "539 km by road (412 km direct)" and friends.
export function describeDistance({ primaryMode, groundInfo, straightLineKm }) {
  const direct = `${straightLineKm.toFixed(0)} km direct`;
  if (primaryMode === "flight") return `${direct} distance`;
  if (primaryMode === "ferry") return `${(straightLineKm * FERRY_DETOUR_FACTOR).toFixed(0)} km by ferry (${direct})`;
  // The "incl. ferry" note only makes sense when the ferry portion is split
  // into its own leg: any crossing for a car, a real sea ferry (not the
  // tunnel shuttle) for a bus — never for the train, whose crossing is
  // noted in its own caveat instead.
  const seaFerryKm = (groundInfo.ferryKm || 0) - (groundInfo.shuttleKm || 0);
  const noteFerry = (primaryMode === "car" && groundInfo.ferryKm > 1) || (primaryMode === "bus" && seaFerryKm > 1);
  const roadKm = groundInfo.km ?? straightLineKm;
  return `${roadKm.toFixed(0)} km by road${noteFerry ? " (incl. ferry)" : ""} (${direct})`;
}

export function describeTripSummary(trip) {
  return [
    `${trip.origin.label} → ${trip.destination.label}`,
    countLabel(trip.travelers, "traveler"),
    describeDistance(trip),
    trip.tripMultiplier === 2 ? "round trip" : "one-way",
  ].join(" · ");
}

// The map is a canvas, so screen readers get this description of it
// instead, e.g. "Map of the route from Amsterdam to Bangkok, flying from
// Schiphol to Suvarnabhumi".
export function describeMap(trip) {
  const base = `Map of the route from ${trip.origin.label} to ${trip.destination.label}`;
  if (trip.primaryMode === "flight" && trip.originAirport && trip.destinationAirport) {
    return `${base}, flying from ${trip.originAirport.name} to ${trip.destinationAirport.name}`;
  }
  return base;
}

// What a screen reader announces when the results appear.
export function describeResultForScreenReader(trip) {
  return `Result: ${formatKg(trip.totalKg)} in total, ${formatKg(trip.perPersonKg)} per person. ${describeTripSummary(
    trip,
  )}.`;
}

// The "greener alternative" tip, or null when there isn't one.
export function describeAlternative(alternative, primaryMode, totalKg) {
  if (!alternative) return null;
  const pct = Math.round(alternative.savingsPct * 100);
  return `💡 ${MODE_LABELS[alternative.mode]} instead of ${MODE_LABELS[
    primaryMode
  ].toLowerCase()} would cut this trip's footprint by about ${pct}% (${formatKg(
    alternative.totalKg,
  )} instead of ${formatKg(totalKg)}).`;
}

// Car fuel only matters when a car leg is actually in the picture.
export function legsIncludeCar(legs) {
  return legs.some((leg) => leg.mode.startsWith("Car"));
}

// Before calculating, a guess from the selected mode alone: Ferry mode
// never uses the fuel (even "with a car" ferry travel has its own fixed
// per-passenger factor), and Train and Bus mode never have a car leg.
export function modeMayUseCar(mode) {
  return mode !== "train" && mode !== "bus" && mode !== "ferry";
}
