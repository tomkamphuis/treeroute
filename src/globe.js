// ---- Pixel map data ---------------------------------------------------------
// Builds what the pixel-art world map should plot for the calculated trip —
// pure data (lat/lng points and the arcs connecting them), with no rendering
// logic of its own (see pixelmap.js). Ground modes (car/train/ferry) get one
// arc straight between the two places; a flight gets three — short ground
// legs to and from each airport, with a highlighted arc between them.
export const GLOBE_COLORS = {
  origin: "#22d3ee",
  destination: "#f472b6",
  airport: "#94a3b8",
  groundArc: "#5eead4",
  flightArc: "#fbbf24",
  modeArcs: { car: "#38bdf8", train: "#34d399", bus: "#c084fc", ferry: "#60a5fa" },
};

function toPoint(place, color, label) {
  return { lat: place.lat, lng: place.lon, color, label };
}

function arcBetween(start, end, color) {
  return { startLat: start.lat, startLng: start.lng, endLat: end.lat, endLng: end.lng, color };
}

/** @typedef {import("./types.js").Place} Place */
/** @typedef {import("./types.js").Airport} Airport */
/** @typedef {import("./types.js").GlobeData} GlobeData */
/**
 * @param {Place} origin
 * @param {Place} destination
 * @param {string} primaryMode
 * @param {Airport | null} [originAirport]
 * @param {Airport | null} [destinationAirport]
 * @returns {GlobeData}
 */
export function buildGlobeData(origin, destination, primaryMode, originAirport, destinationAirport) {
  const originPoint = toPoint(origin, GLOBE_COLORS.origin, origin.label);
  const destinationPoint = toPoint(destination, GLOBE_COLORS.destination, destination.label);

  if (primaryMode === "flight" && originAirport && destinationAirport) {
    const fromAirport = toPoint(originAirport, GLOBE_COLORS.airport, originAirport.name);
    const toAirport = toPoint(destinationAirport, GLOBE_COLORS.airport, destinationAirport.name);
    return {
      points: [originPoint, fromAirport, toAirport, destinationPoint],
      arcs: [
        arcBetween(originPoint, fromAirport, GLOBE_COLORS.groundArc),
        arcBetween(fromAirport, toAirport, GLOBE_COLORS.flightArc),
        arcBetween(toAirport, destinationPoint, GLOBE_COLORS.groundArc),
      ],
    };
  }

  return {
    points: [originPoint, destinationPoint],
    arcs: [arcBetween(originPoint, destinationPoint, GLOBE_COLORS.modeArcs[primaryMode] || GLOBE_COLORS.groundArc)],
  };
}
