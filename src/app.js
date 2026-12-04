// ---- Page wiring ---------------------------------------------------------------
// Connects the form to the calculation and renders the results card. All
// logic lives in the other modules; this file only reads inputs and writes
// DOM.
import { formatAbsorbYears, formatKg, formatTreeMagnitude } from "./format.js";
import { buildGlobeData } from "./globe.js";
import { setupPlaceSearch } from "./place-search.js";
import {
  describeAlternative,
  describeMap,
  describeResultForScreenReader,
  describeTripSummary,
  legsIncludeCar,
  modeMayUseCar,
} from "./presenters.js";
import { TREE_HORIZON_YEARS, computeTreeCompensation } from "./trees.js";
import { calculateTrip, validateTripInput } from "./trip.js";

/** @typedef {import("./types.js").Trip} Trip */
/** @typedef {import("./types.js").Leg} Leg */
/** @typedef {import("./types.js").GlobeData} GlobeData */
/** @typedef {import("./types.js").TripInput} TripInput */
/** @typedef {import("./types.js").Place} Place */
/** @typedef {import("./types.js").Warning} Warning */

/**
 * @typedef {object} AppDeps
 * @property {(input: TripInput) => Promise<Trip>} [calculate]
 * @property {(data: GlobeData) => void} [plot]
 * @property {(query: string) => Promise<Place[]>} [search]
 */

const ELEMENT_IDS = {
  form: "tripForm",
  originInput: "originInput",
  originSuggestions: "originSuggestions",
  destinationInput: "destinationInput",
  destinationSuggestions: "destinationSuggestions",
  travelersInput: "travelersInput",
  modeSelect: "modeSelect",
  carFuelSelect: "carFuelSelect",
  carFuelField: "carFuelField",
  tripTypeSelect: "tripTypeSelect",
  calculateBtn: "calculateBtn",
  errorBox: "errorBox",
  resultsStatus: "resultsStatus",
  results: "results",
  mapEmbed: "mapEmbed",
  resultsWarning: "resultsWarning",
  resultsSummary: "resultsSummary",
  legsList: "legsList",
  resultsTotal: "resultsTotal",
  resultsNote: "resultsNote",
  resultsAlt: "resultsAlt",
  shortTripOptions: "shortTripOptions",
  shortTripList: "shortTripList",
};

// Looks up every element the app needs; throws naming any that are missing.
/**
 * @param {Document} doc
 * @returns {{ [K in keyof typeof ELEMENT_IDS]: any }}
 */
export function getElements(doc) {
  const ui = /** @type {{ [K in keyof typeof ELEMENT_IDS]: any }} */ ({});
  const missing = [];
  for (const [key, id] of Object.entries(ELEMENT_IDS)) {
    ui[key] = doc.getElementById(id);
    if (!ui[key]) missing.push(`#${id}`);
  }
  if (missing.length) throw new Error(`missing element(s): ${missing.join(", ")}`);
  return ui;
}

export function showError(ui, message) {
  ui.errorBox.textContent = message;
  ui.errorBox.hidden = false; // role="alert": announced by screen readers
  ui.results.hidden = true;
  ui.resultsStatus.textContent = "";
}

export function hideError(ui) {
  ui.errorBox.hidden = true;
}

/**
 * @param {HTMLElement} element
 * @param {Warning | null} warning
 */
export function setWarning(element, warning) {
  if (!warning) {
    element.hidden = true;
    return;
  }
  element.textContent = warning.text;
  element.classList.toggle("info", warning.level === "info");
  element.hidden = false;
}

function div(doc, className, text) {
  const element = doc.createElement("div");
  element.className = className;
  if (text != null) element.textContent = text;
  return element;
}

// One itinerary row. Text goes in via textContent: leg labels can contain
// names from external datasets (e.g. airport names).
/**
 * @param {Document} doc
 * @param {Leg} leg
 */
export function createLegItem(doc, leg) {
  const info = div(doc, "leg-info");
  info.append(div(doc, "leg-mode", leg.mode), div(doc, "leg-detail", leg.detail));
  // Non-CO2 share for flights, shown separately rather than folded silently
  // into the total — it can drive over a third of the result.
  if (leg.nonCo2Kg != null) {
    info.append(div(doc, "leg-sub", `of which ${formatKg(leg.nonCo2Kg)} are non-CO2 effects (contrails, NOx)`));
  }
  const li = doc.createElement("li");
  li.className = "leg-item";
  const icon = div(doc, "leg-icon", leg.icon);
  icon.setAttribute("aria-hidden", "true"); // decorative: the mode is in the text
  li.append(icon, info, div(doc, "leg-value", formatKg(leg.totalKg)));
  return li;
}

export function renderLegList(list, legs) {
  list.replaceChildren(...legs.map((leg) => createLegItem(list.ownerDocument, leg)));
}

// The sentence under the tree-years figure.
export function treeAbsorbText(result) {
  if (result.mode === "fixed") {
    const { trees, years } = result;
    return {
      lead: `🌳 Plant ${trees} tree${trees > 1 ? "s" : ""} today and this trip is absorbed in about ${formatAbsorbYears(
        years.mid,
      )} years`,
      range: `(${formatAbsorbYears(years.favourable)}–${formatAbsorbYears(years.unfavourable)})`,
      tail: ".",
    };
  }
  return {
    lead: `🌳 It takes about ${result.trees.mid} trees`,
    range: `(${result.trees.favourable}–${result.trees.unfavourable})`,
    tail: ` growing for ${TREE_HORIZON_YEARS} years to absorb this trip.`,
  };
}

const TREE_TOOLTIP =
  "Young trees absorb less in their first years, so the central time is a bit optimistic. Stored carbon only counts while the trees stand — experts say forest carbon needs roughly 100 years of permanence to really count. These figures illustrate scale only; they're not a certified offset.";

// The small "i" button with an explanation bubble (same markup as the ones
// in index.html): the button is named by `label`, and the bubble is its
// description, so screen readers read both.
export function createInfoTip(doc, id, label, text) {
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "info-tip";
  button.setAttribute("aria-label", label);
  button.setAttribute("aria-describedby", id);
  const bubble = doc.createElement("span");
  bubble.className = "tooltip-bubble";
  bubble.id = id;
  bubble.setAttribute("role", "tooltip");
  bubble.textContent = text;
  button.append("i", bubble);
  return button;
}

export const TOOLTIP_EDGE_MARGIN_PX = 8;

// How far (px) to slide a bubble sideways so it stays inside the viewport,
// given where it would sit centred on its "i".
export function tooltipShift(left, right, viewportWidth, margin = TOOLTIP_EDGE_MARGIN_PX) {
  if (left < margin) return margin - left;
  if (right > viewportWidth - margin) return Math.max(margin - left, viewportWidth - margin - right);
  return 0;
}

// Slides a tooltip's bubble back on screen (the "i" near a phone's edge
// would otherwise push half of it off).
export function keepTooltipOnScreen(tip, viewportWidth) {
  const bubble = tip.querySelector(".tooltip-bubble");
  if (!bubble) return;
  bubble.style.setProperty("--tip-shift", "0px");
  const { left, right } = bubble.getBoundingClientRect();
  bubble.style.setProperty("--tip-shift", `${tooltipShift(left, right, viewportWidth)}px`);
}

// Tooltip behaviour for every .info-tip on the page, including ones added
// later: kept on screen when shown, and Escape hides an open one without
// moving focus (WCAG 1.4.13); it shows again the next time it's hovered or
// focused.
export function setupTooltips(doc) {
  const tipOf = (e) => e.target?.closest?.(".info-tip");
  const show = (e) => {
    const tip = tipOf(e);
    // clientWidth leaves out a desktop scrollbar; innerWidth is the fallback
    // where there's no layout.
    if (tip) keepTooltipOnScreen(tip, doc.documentElement.clientWidth || doc.defaultView?.innerWidth || 0);
  };
  doc.addEventListener("focusin", show);
  doc.addEventListener("mouseover", show);
  doc.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const tip = doc.activeElement?.closest?.(".info-tip");
    if (tip) tip.classList.add("tip-dismissed");
  });
  const reset = (e) => tipOf(e)?.classList.remove("tip-dismissed");
  doc.addEventListener("focusout", reset);
  doc.addEventListener("mouseout", reset);
}

// Renders the tree-years / years-to-absorb block, or hides it below the
// minimum. Wording deliberately avoids "compensated" or "climate neutral" —
// the emission happens in hours, the uptake in years.
export function renderTreeCompensation(container, kgCo2e, isPerPerson) {
  const doc = container.ownerDocument;
  const result = computeTreeCompensation(kgCo2e);
  container.replaceChildren();
  container.hidden = !result;
  if (!result) return;

  const span = (className, text) => {
    const element = doc.createElement("span");
    element.className = className;
    element.textContent = text;
    return element;
  };

  const strong = doc.createElement("strong");
  strong.textContent = `${formatTreeMagnitude(result.treeYears.mid)} tree-years`;
  const tip = createInfoTip(doc, "treeYearsTip", "About tree-years", TREE_TOOLTIP);

  const yearsLine = doc.createElement("p");
  yearsLine.className = "tree-years-line";
  yearsLine.append(
    "≈ ",
    strong,
    " ",
    span(
      "tree-range",
      `(${formatTreeMagnitude(result.treeYears.favourable)}–${formatTreeMagnitude(result.treeYears.unfavourable)})`,
    ),
    " ",
    span("tree-basis", isPerPerson ? "per person" : "total"),
    " ",
    tip,
  );

  const absorb = treeAbsorbText(result);
  const absorbLine = doc.createElement("p");
  absorbLine.className = "tree-absorb-line";
  absorbLine.append(absorb.lead, " ", span("tree-range", absorb.range), absorb.tail);

  const block = div(doc, "tree-compensation");
  block.append(yearsLine, absorbLine);
  container.append(block);
}

export function renderTotal(element, trip) {
  const doc = element.ownerDocument;
  const label = doc.createElement("span");
  const perPerson = doc.createElement("span");
  perPerson.className = "per-person";
  perPerson.textContent = `${formatKg(trip.perPersonKg)} per person`;
  label.append("Total footprint", perPerson);
  const total = doc.createElement("span");
  total.textContent = formatKg(trip.totalKg);
  element.replaceChildren(label, total);
}

export function setCarFuelVisibility(ui, hasCar) {
  ui.carFuelField.hidden = !hasCar;
}

/**
 * @param {ReturnType<typeof getElements>} ui
 * @param {Trip} trip
 * @param {((data: GlobeData) => void) | undefined} plot
 */
export function renderResults(ui, trip, plot) {
  setWarning(ui.resultsWarning, trip.warning);
  ui.resultsSummary.textContent = describeTripSummary(trip);
  renderLegList(ui.legsList, trip.legs);
  renderLegList(ui.shortTripList, trip.shortTripLegs);
  ui.shortTripOptions.hidden = trip.shortTripLegs.length === 0;
  renderTotal(ui.resultsTotal, trip);
  renderTreeCompensation(ui.resultsNote, trip.perPersonKg, true);

  const altText = describeAlternative(trip.alternative, trip.primaryMode, trip.totalKg);
  ui.resultsAlt.textContent = altText ?? "";
  ui.resultsAlt.hidden = !altText;

  setCarFuelVisibility(ui, legsIncludeCar(trip.legs));

  ui.mapEmbed.setAttribute("aria-label", describeMap(trip));
  ui.resultsStatus.textContent = describeResultForScreenReader(trip);

  // Shown before plotting: the map box sits inside #results, so it only has
  // a real size (and the map can project points onto it) once visible.
  ui.results.hidden = false;
  if (plot) {
    plot(buildGlobeData(trip.origin, trip.destination, trip.primaryMode, trip.originAirport, trip.destinationAirport));
  }
}

/**
 * @param {ReturnType<typeof getElements>} ui
 * @returns {TripInput}
 */
export function readTripInput(ui) {
  return {
    origin: ui.originInput.selectedPlace,
    destination: ui.destinationInput.selectedPlace,
    travelers: Number(ui.travelersInput.value),
    mode: ui.modeSelect.value,
    carFuel: ui.carFuelSelect.value,
    tripType: ui.tripTypeSelect.value,
  };
}

// Validates, calculates and renders one submission. Resolves to the
// calculated trip, or null when it was rejected or failed.
/**
 * @param {ReturnType<typeof getElements>} ui
 * @param {AppDeps} [deps]
 * @returns {Promise<Trip | null>}
 */
export async function handleSubmit(ui, { calculate = calculateTrip, plot } = {}) {
  hideError(ui);
  const input = readTripInput(ui);
  const invalid = validateTripInput(input);
  if (invalid) {
    showError(ui, invalid);
    return null;
  }

  const button = ui.calculateBtn;
  const originalBtnText = button.textContent;
  button.disabled = true;
  button.textContent = "Calculating…";
  let trip;
  try {
    trip = await calculate(input);
  } catch (err) {
    console.error(err);
    showError(ui, "Something went wrong while calculating this trip. Please try again.");
    return null;
  } finally {
    button.disabled = false;
    button.textContent = originalBtnText;
  }

  renderResults(ui, trip, plot);
  return trip;
}

// Wires the whole page. Returns the element map (handy for tests).
/**
 * @param {Document} doc
 * @param {AppDeps} [deps]
 */
export function initApp(doc, { calculate, plot, search } = {}) {
  const ui = getElements(doc);
  setupTooltips(doc);
  setupPlaceSearch(ui.originInput, ui.originSuggestions, { search });
  setupPlaceSearch(ui.destinationInput, ui.destinationSuggestions, { search });

  ui.modeSelect.addEventListener("change", () => setCarFuelVisibility(ui, modeMayUseCar(ui.modeSelect.value)));
  ui.form.addEventListener("submit", (e) => {
    e.preventDefault();
    handleSubmit(ui, { calculate, plot });
  });
  return ui;
}
