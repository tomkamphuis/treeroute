// ---- Display formatting -----------------------------------------------------
import { TREE_HORIZON_YEARS } from "./trees.js";

// "1 traveler", "3 travelers", "2 cars".
export function countLabel(count, singular) {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

// Rounded to whole kilograms — decimals would suggest a precision this
// estimate-based model doesn't have.
export function formatKg(kg) {
  if (kg >= 1000) return `${(kg / 1000).toFixed(2)} t CO2e`;
  return `${Math.round(kg)} kg CO2e`;
}

// Tree-years rounds to one decimal below 10, whole numbers at or above it
// — more decimals would suggest a precision a 4x-variable uptake rate
// doesn't support.
export function formatTreeMagnitude(value) {
  return value < 10 ? value.toFixed(1) : String(Math.round(value));
}

// Years-to-absorb is always shown as a plain whole number ("about 9
// years", not "9.3") — people count years that way — capped at "30+"
// beyond the 30-year growth horizon rather than an arbitrary larger one.
export function formatAbsorbYears(value) {
  if (value > TREE_HORIZON_YEARS) return `${TREE_HORIZON_YEARS}+`;
  return String(Math.round(value));
}
