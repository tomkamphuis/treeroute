// ---- Feasibility warnings -------------------------------------------------------
// When the chosen mode isn't realistic for this trip, or part of the route
// had to be estimated, warn that the numbers are illustrative rather than a
// real travel option.
import { BUS_FEASIBLE_MAX_KM, CAR_FEASIBLE_MAX_KM, TRAIN_FEASIBLE_MAX_KM } from "./comparison.js";

// Manually choosing Ferry has no way to confirm a real crossing exists for
// the chosen places at all — there's no ferry-route dataset behind it, just
// a distance multiplied by a factor. Beyond this distance, no real single
// direct ferry line is remotely plausible (the longest real routes, e.g.
// Mediterranean or Baltic long-hauls, are still well under this), so it's
// flagged as almost certainly not a real itinerary.
export const FERRY_PLAUSIBLE_MAX_KM = 1000;

// Only a genuinely short, local-scale hop is where "there might not be a
// real direct line at all" is a realistic concern (e.g. two small towns).
// A route between two sizeable places, or any international one, is a safe
// bet and doesn't need that caveat — it was previously shown for every
// train result regardless of distance, including a 539 km Amsterdam–London
// Eurostar trip.
export const LOCAL_TRAIN_CAVEAT_MAX_KM = 100;

/** @typedef {import("./types.js").Warning} Warning */

/** @type {(text: string) => Warning} */
const info = (text) => ({ level: "info", text: `ℹ️ ${text}` });
/** @type {(text: string) => Warning} */
const warning = (text) => ({ level: "warning", text: `⚠️ ${text}` });

function flightWarning({ airportLookupFailed, originTransfer, destinationTransfer }) {
  if (airportLookupFailed) {
    return info(
      "Couldn't find a specific airport near one of these places, so this uses straight-line distance between the places themselves rather than real airport-to-airport routing.",
    );
  }
  if (originTransfer?.source === "estimated" || destinationTransfer?.source === "estimated") {
    return info(
      "Couldn't reach the routing service for the airport transfer, so that leg's distance is estimated from straight-line distance rather than an actual route.",
    );
  }
  return null;
}

function ferryWarning({ straightLineKm }) {
  if (straightLineKm > FERRY_PLAUSIBLE_MAX_KM) {
    return warning(
      `${straightLineKm.toFixed(
        0,
      )} km is far beyond any real single ferry crossing — there's almost certainly no direct ferry service between these places. Treat this as illustrative only, not a real itinerary.`,
    );
  }
  return info(
    "This assumes a direct ferry crossing exists between these places. The app can't verify real ferry routes or port access — only use Ferry mode for a crossing you already know operates.",
  );
}

const GROUND_MODES = {
  car: { feasibleMax: CAR_FEASIBLE_MAX_KM, noun: "car trip" },
  train: { feasibleMax: TRAIN_FEASIBLE_MAX_KM, noun: "train journey" },
  bus: { feasibleMax: BUS_FEASIBLE_MAX_KM, noun: "bus journey" },
};

// As with rail, there's no timetable API behind a bus trip: the road route
// stands in for the bus route, and nothing confirms a line exists.
function busCaveat(hasFerryCrossing) {
  if (hasFerryCrossing) {
    return info(
      "This route needs a sea crossing: coaches take the ferry, which the Ferry leg below covers. Bus distance follows the road route — the app can't confirm a coach line actually serves these places.",
    );
  }
  return info(
    "Bus distance follows the road route — the app can't confirm a bus or coach line actually connects these two places.",
  );
}

function groundWarning({ mode, groundKm, groundSource, straightLineKm, hasFerryCrossing }) {
  if (groundSource === "no-route") {
    return warning(
      "No drivable (or ferry) route was found between these places — this falls back to straight-line distance and should be treated as illustrative only.",
    );
  }
  // The distance the legs were actually costed on: the routed/estimated road
  // distance, or straight-line when the trip was too long to route at all.
  const usedKm = groundKm ?? straightLineKm;
  const { feasibleMax, noun } = GROUND_MODES[mode];
  if (usedKm > feasibleMax) {
    return warning(
      `${usedKm.toFixed(0)} km in one go isn't a realistic direct ${noun} — treat this as an illustrative estimate only.`,
    );
  }
  if (groundSource === "estimated") {
    return info(
      `Couldn't reach the routing service, so the road distance (${usedKm.toFixed(
        0,
      )} km) is estimated from straight-line distance rather than an actual route.`,
    );
  }
  if (mode === "bus") return busCaveat(hasFerryCrossing);
  if (mode !== "train") return null;
  // A real (non-shuttle) ferry leg means this trip genuinely can't be done
  // by train alone — there's no rail link across open sea, so the generic
  // "can't confirm a direct line" caveat below (written for a plain local
  // hop) would be actively misleading here.
  if (hasFerryCrossing) {
    return info(
      "This route needs a real sea crossing — not a single direct train. The Ferry leg below covers that crossing; the rail portions assume a station and service exist along the way.",
    );
  }
  // There's no rail-network API behind this — road distance stands in for
  // rail distance, and nothing confirms a station or a direct line actually
  // connects these two specific places. Only shown for a short, local hop.
  if (groundKm != null && groundKm <= LOCAL_TRAIN_CAVEAT_MAX_KM) {
    return info(
      "Rail distance is approximated from the road route — the app can't confirm a station or a direct line actually connects these two places, especially for a short, local hop.",
    );
  }
  return null;
}

// Returns { level: "info" | "warning", text } or null.
export function feasibilityWarning(input) {
  switch (input.mode) {
    case "flight":
      return flightWarning(input);
    case "ferry":
      return ferryWarning(input);
    case "car":
    case "train":
    case "bus":
      return groundWarning(input);
    default:
      throw new RangeError(`unknown mode: ${input.mode}`);
  }
}
