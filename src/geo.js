// ---- Distance -------------------------------------------------------------
const EARTH_RADIUS_KM = 6371;

export function toRad(deg) {
  return (deg * Math.PI) / 180;
}

// Great-circle distance between two lat/lon pairs, in km.
export function haversineKm(lat1, lon1, lat2, lon2) {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Same, for two { lat, lon } points.
export function distanceBetween(pointA, pointB) {
  return haversineKm(pointA.lat, pointA.lon, pointB.lat, pointB.lon);
}
