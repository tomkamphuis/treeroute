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

  // ARIA combobox pattern: screen readers announce the input as a search
  // box with a popup list, read the highlighted suggestion as the arrow keys
  // move (aria-activedescendant — focus itself never leaves the input), and
  // hear the result count through a live region.
  if (!box.id) box.id = `${input.id || "place"}-suggestions`;
  const optionId = (/** @type {number} */ i) => `${box.id}-option-${i}`;
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", box.id);
  input.setAttribute("aria-expanded", "false");
  box.setAttribute("role", "listbox");
  if (!box.hasAttribute("aria-label")) box.setAttribute("aria-label", "Suggestions");
  const status = doc.createElement("div");
  status.className = "sr-only";
  status.setAttribute("role", "status");
  box.after(status);

  const announce = (/** @type {string} */ text) => {
    status.textContent = text;
  };

  function setOpen(isOpen) {
    box.classList.toggle("open", isOpen);
    input.setAttribute("aria-expanded", String(isOpen && matches.length > 0));
    if (!isOpen) input.removeAttribute("aria-activedescendant");
  }
  const open = () => setOpen(true);
  const close = () => setOpen(false);

  // "Searching…" / "No matching place found": shown in the box for sighted
  // users, announced through the live region for everyone else (the list
  // itself holds only real options).
  function showMessage(text) {
    const message = doc.createElement("div");
    message.className = "suggestion-empty";
    message.setAttribute("aria-hidden", "true");
    message.textContent = text;
    box.replaceChildren(message);
    open();
    announce(text);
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
        item.id = optionId(i);
        item.setAttribute("role", "option");
        item.setAttribute("aria-selected", String(i === activeIndex));
        item.textContent = place.label;
        item.addEventListener("mousedown", (e) => {
          e.preventDefault(); // keep focus in the input
          selectPlace(place);
        });
        return item;
      }),
    );
    open();
    if (activeIndex >= 0) {
      input.setAttribute("aria-activedescendant", optionId(activeIndex));
      // The list scrolls; keep the highlighted option visible.
      box.children[activeIndex].scrollIntoView?.({ block: "nearest" });
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  }

  function selectPlace(place) {
    input.value = place.label;
    input.selectedPlace = place;
    matches = [];
    activeIndex = -1;
    close();
    announce("");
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
      announce("");
      return;
    }

    const myToken = ++requestToken;
    matches = []; // the old list no longer matches what's typed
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
      if (matches.length) {
        announce(
          `${matches.length} suggestion${matches.length === 1 ? "" : "s"}, use the up and down arrows to choose`,
        );
      }
    }, debounceMs);
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && box.classList.contains("open")) {
      e.preventDefault(); // don't also clear the field or close a dialog
      close();
      return;
    }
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
    }
  });

  input.addEventListener("blur", () => {
    setTimeout(close, BLUR_CLOSE_DELAY_MS);
  });

  return input;
}
