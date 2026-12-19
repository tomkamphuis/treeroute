// ---- Shared types (JSDoc only) ----------------------------------------------
// The shapes that cross module boundaries, written as JSDoc so `npm run
// typecheck` (tsc --checkJs) can verify them without a build step. Nothing
// here runs; other modules refer to these with
// /** @typedef {import("./types.js").Leg} Leg */.

/**
 * A point on the map. Places from the search box also carry a label and,
 * when Photon knows it, an ISO country code.
 * @typedef {object} Point
 * @property {number} lat
 * @property {number} lon
 */

/**
 * @typedef {Point & { label: string, countryCode?: string | null, countryName?: string | null }} Place
 */

/**
 * A scheduled-service airport from the OurAirports dataset.
 * @typedef {Point & { name: string, code: string | null }} Airport
 */

/**
 * @typedef {"car" | "train" | "bus" | "ferry" | "flight"} Mode
 * @typedef {Mode | "auto"} ModeChoice
 * @typedef {"oneway" | "round"} TripType
 */

/**
 * One row of an itinerary.
 * @typedef {object} Leg
 * @property {string} icon
 * @property {string} mode Display label, e.g. "Car to Schiphol".
 * @property {number} distanceKm
 * @property {string} detail How the figure was calculated.
 * @property {number} totalKg kg CO2e for all travelers.
 * @property {number} [nonCo2Kg] Flights only: the non-CO2 share of totalKg.
 */

/**
 * Road distance between two points, as far as the router could tell.
 * `km` is null when there's no realistic road route (or it wasn't checked).
 * @typedef {object} GroundInfo
 * @property {number | null} km
 * @property {number | null} carKm
 * @property {number | null} ferryKm
 * @property {number | null} shuttleKm
 * @property {"routed" | "estimated" | "no-route" | "unavailable"} source
 */

/**
 * @typedef {object} CarFuelInfo
 * @property {number} kgPerKm
 * @property {string} label
 */

/**
 * @typedef {object} Warning
 * @property {string} text
 * @property {"warning" | "info"} level
 */

/**
 * @typedef {object} Alternative
 * @property {string} mode
 * @property {number} totalKg
 * @property {number} savingsPct
 */

/**
 * What the form submits.
 * @typedef {object} TripInput
 * @property {Place | null} origin
 * @property {Place | null} destination
 * @property {number} travelers
 * @property {ModeChoice | string} [mode]
 * @property {string} [carFuel]
 * @property {TripType | string} [tripType]
 */

/**
 * A finished calculation, everything the results card shows.
 * @typedef {object} Trip
 * @property {Place} origin
 * @property {Place} destination
 * @property {number} travelers
 * @property {Mode} primaryMode
 * @property {Leg[]} legs
 * @property {Leg[]} shortTripLegs
 * @property {number} tripMultiplier
 * @property {number} straightLineKm
 * @property {GroundInfo} groundInfo
 * @property {boolean} isInternationalTrain
 * @property {number} totalKg
 * @property {number} perPersonKg
 * @property {Warning | null} warning
 * @property {Alternative | null} alternative
 * @property {GroundInfo | null} originTransfer
 * @property {GroundInfo | null} destinationTransfer
 * @property {boolean} airportLookupFailed
 * @property {Airport | null} originAirport
 * @property {Airport | null} destinationAirport
 */

/**
 * What the map plots: labelled points and the arcs between them.
 * @typedef {{ lat: number, lng: number, color: string, label: string | null }} GlobePoint
 * @typedef {{ startLat: number, startLng: number, endLat: number, endLng: number, color: string }} GlobeArc
 * @typedef {{ points: GlobePoint[], arcs: GlobeArc[] }} GlobeData
 */

export {};
