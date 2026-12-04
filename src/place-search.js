// ---- Live place search (autocomplete) --------------------------------------
import { searchPlaces } from "./places.js";

export const GEOCODE_MIN_CHARS = 3;
export const GEOCODE_DEBOUNCE_MS = 400;
// Long enough for a click on a suggestion (mousedown) to land before the
// blur closes the box.
export const BLUR_CLOSE_DELAY_MS = 150;

// Wires a text input + suggestions box into a debounced live search. The
// chosen place is exposed as input.selectedPlace (null until one is picked,
// and reset as soon as the user types again).
/** @typedef {import("./types.js").Place} Place */
/**
 * @typedef {HTMLInputElement & { selectedPlace?: Place | null }} PlaceInput
 */

/**
 * @param {PlaceInput} input
 * @param {HTMLElement} box
 * @param {{ search?: (query: string) => Promise<Place[]>, debounceMs?: number, minChars?: number }} [options]
 * @returns {PlaceInput}
 */
export function setupPlaceSearch(
  input,
  box,
  { search = searchPlaces, debounceMs = GEOCODE_DEBOUNCE_MS, minChars = GEOCODE_MIN_CHARS } = {},
) {
  if (!input || !box) throw new TypeError("setupPlaceSearch needs an input and a suggestions element");
  const doc = input.ownerDocument;
  let activeIndex = -1;
  /** @type {Place[]} */
  let matches = [];
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let debounceTimer;
  let requestToken = 0;

  input.selectedPlace = null;

  const open = () => box.classList.add("open");
  const close = () => box.classList.remove("open");

  function showMessage(text) {
    const message = doc.createElement("div");
    message.className = "suggestion-empty";
    message.textContent = text;
    box.replaceChildren(message);
    open();
  }

  function renderMatches() {
    if (matches.length === 0) {
      showMessage("No matching place found");
      return;
    }
    box.replaceChildren(
      ...matches.map((place, i) => {
        const item = doc.createElement("div");
        item.className = "suggestion-item" + (i === activeIndex ? " active" : "");
        item.textContent = place.label;
        item.addEventListener("mousedown", (e) => {
          e.preventDefault(); // keep focus in the input
          selectPlace(place);
        });
        return item;
      }),
    );
    open();
  }

  function selectPlace(place) {
    input.value = place.label;
    input.selectedPlace = place;
    matches = [];
    activeIndex = -1;
    close();
  }

  input.addEventListener("input", () => {
    input.selectedPlace = null;
    activeIndex = -1;
    clearTimeout(debounceTimer);
    const query = input.value.trim();

    if (query.length < minChars) {
      requestToken++; // drop any request still in flight
      matches = [];
      close();
      return;
    }

    const myToken = ++requestToken;
    showMessage("Searching…");
    debounceTimer = setTimeout(async () => {
      /** @type {Place[]} */
      let results;
      try {
        results = await search(query);
      } catch {
        results = [];
      }
      if (myToken !== requestToken) return; // a newer keystroke superseded this request
      matches = results;
      renderMatches();
    }, debounceMs);
  });

  input.addEventListener("keydown", (e) => {
    if (!box.classList.contains("open") || matches.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      activeIndex = (activeIndex + 1) % matches.length;
      renderMatches();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      activeIndex = (activeIndex - 1 + matches.length) % matches.length;
      renderMatches();
    } else if (e.key === "Enter") {
      e.preventDefault();
      selectPlace(matches[activeIndex] || matches[0]);
    } else if (e.key === "Escape") {
      close();
    }
  });

  input.addEventListener("blur", () => {
    setTimeout(close, BLUR_CLOSE_DELAY_MS);
  });

  return input;
}
