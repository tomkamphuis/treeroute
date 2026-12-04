// ---- Tree compensation ------------------------------------------------
// Per "Compensation display: tree-years and time to absorb" — two linked
// figures: tree-years (how big the emission is, E/k) and years to absorb
// for a concrete number of trees (E/(N*k*s)). Always a central value with
// a favourable/unfavourable range, never a claim that the trip is
// "compensated" — the emission happens in hours, uptake takes years.
// k = CO2 uptake per tree per year (kg); s = survival rate of newly
// planted trees. Sources are secondary (a LinkedIn article for k, general
// monitoring figures for s) — explicitly flagged in the source doc as
// needing a proper forestry citation before any real launch.
import { assertNonNegativeNumber, assertPositiveInteger } from "./validate.js";

export const TREE_UPTAKE_KG_PER_YEAR = { favourable: 40, mid: 24, unfavourable: 10 };
export const TREE_SURVIVAL_RATE = { favourable: 0.8, mid: 0.7, unfavourable: 0.5 };
export const TREE_HORIZON_YEARS = 30; // a 30-year-old tree has stored ~1 tonne CO2
// Below this (= 1 tree-year at the central rate), the figure adds nothing.
export const COMPENSATION_MIN_KG = TREE_UPTAKE_KG_PER_YEAR.mid;

const SCENARIOS = ["mid", "favourable", "unfavourable"];

// Years for `trees` trees, each absorbing k kg/year with survival rate s,
// to take up kgCo2e.
export function yearsToAbsorb(kgCo2e, trees, k, s) {
  assertNonNegativeNumber(kgCo2e, "kgCo2e");
  assertPositiveInteger(trees, "trees");
  if (!(k > 0) || !(s > 0)) throw new RangeError("uptake k and survival s must both be > 0");
  return kgCo2e / (trees * k * s);
}

/**
 * @typedef {{ favourable: number, mid: number, unfavourable: number }} Range
 * @typedef {{ mode: "fixed", trees: number, years: Range, treeYears: Range }
 *   | { mode: "horizon", trees: Range, treeYears: Range }} TreeCompensation
 */

// { mid, favourable, unfavourable } from a function of (k, s).
/**
 * @param {(k: number, s: number) => number} fn
 * @returns {Range}
 */
function range(fn) {
  return /** @type {Range} */ (
    Object.fromEntries(SCENARIOS.map((key) => [key, fn(TREE_UPTAKE_KG_PER_YEAR[key], TREE_SURVIVAL_RATE[key])]))
  );
}

// Decides which of the display's three cases applies (1 tree, 10 trees, or
// "how many trees for the 30-year horizon") and returns everything needed
// to render it — or null below COMPENSATION_MIN_KG, where the figure would
// round to under 1 tree-year and isn't worth showing at all.
/**
 * @param {number} kgCo2e
 * @returns {TreeCompensation | null}
 */
export function computeTreeCompensation(kgCo2e) {
  assertNonNegativeNumber(kgCo2e, "kgCo2e");
  if (kgCo2e < COMPENSATION_MIN_KG) return null;

  const treeYears = range((k) => kgCo2e / k);

  for (const trees of [1, 10]) {
    const years = range((k, s) => yearsToAbsorb(kgCo2e, trees, k, s));
    if (years.mid <= TREE_HORIZON_YEARS) return { treeYears, mode: "fixed", trees, years };
  }

  return {
    treeYears,
    mode: "horizon",
    trees: range((k, s) => Math.ceil(kgCo2e / (TREE_HORIZON_YEARS * k * s))),
  };
}
