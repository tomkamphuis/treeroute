// ---- Input guards -----------------------------------------------------------
// The calculation functions are only ever meant to receive sane numbers; a
// NaN or negative distance silently turning into "NaN kg CO2e" on screen is
// far harder to trace than an error naming the bad argument at its source.

export function assertNonNegativeNumber(value, name) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a finite number ≥ 0, got ${value}`);
  }
  return value;
}

export function assertPositiveInteger(value, name) {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a whole number ≥ 1, got ${value}`);
  }
  return value;
}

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
  return point;
}
