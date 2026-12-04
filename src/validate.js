// ---- Input guards -----------------------------------------------------------
// The calculation functions are only ever meant to receive sane numbers; a
// NaN or negative distance silently turning into "NaN kg CO2e" on screen is
// far harder to trace than an error naming the bad argument at its source.

/**
 * @param {unknown} value
 * @param {string} name
 * @returns {asserts value is number}
 */
export function assertNonNegativeNumber(value, name) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a finite number ≥ 0, got ${value}`);
  }
}

/**
 * @param {unknown} value
 * @param {string} name
 * @returns {asserts value is number}
 */
export function assertPositiveInteger(value, name) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a whole number ≥ 1, got ${value}`);
  }
}

/**
 * @param {any} point
 * @param {string} name
 * @returns {asserts point is import("./types.js").Point}
 */
export function assertCoordinates(point, name) {
  if (
    !point ||
    typeof point.lat !== "number" ||
    typeof point.lon !== "number" ||
    !Number.isFinite(point.lat) ||
    !Number.isFinite(point.lon)
  ) {
    throw new TypeError(`${name} must have numeric lat and lon`);
  }
}
