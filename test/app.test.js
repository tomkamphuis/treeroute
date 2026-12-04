import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import {
  createInfoTip,
  createLegItem,
  getElements,
  handleSubmit,
  hideError,
  initApp,
  readTripInput,
  renderLegList,
  renderResults,
  renderTotal,
  renderTreeCompensation,
  setCarFuelVisibility,
  setWarning,
  keepTooltipOnScreen,
  setupTooltips,
  tooltipShift,
  showError,
  treeAbsorbText,
} from "../src/app.js";
import { computeTreeCompensation } from "../src/trees.js";
import { AMSTERDAM, APP_HTML, LONDON, ROTTERDAM, createDom } from "./helpers.js";

function page() {
  const { window } = createDom(APP_HTML);
  return { window, doc: window.document, ui: getElements(window.document) };
}

const CAR_LEG = {
  icon: "🚗",
  mode: "Car",
  distanceKm: 78,
  detail: "0.190 kg CO2e/vehicle-km × 78 km × 1 car",
  totalKg: 14.82,
};
const FLIGHT_LEG = { icon: "✈️", mode: "Flight", distanceKm: 380, detail: "flight detail", totalKg: 96, nonCo2Kg: 28 };

function sampleTrip(overrides = {}) {
  return {
    origin: AMSTERDAM,
    destination: ROTTERDAM,
    travelers: 1,
    tripMultiplier: 1,
    primaryMode: "car",
    straightLineKm: 57,
    groundInfo: { km: 78, ferryKm: 0 },
    legs: [CAR_LEG],
    shortTripLegs: [],
    totalKg: 14.82,
    perPersonKg: 14.82,
    warning: null,
    alternative: null,
    originAirport: null,
    destinationAirport: null,
    ...overrides,
  };
}

describe("getElements", () => {
  it("finds every element the app needs", () => {
    const { ui } = page();
    assert.equal(ui.form.id, "tripForm");
    assert.equal(ui.shortTripList.id, "shortTripList");
  });
  it("throws naming every missing element", () => {
    const { window } = createDom('<form id="tripForm"></form>');
    assert.throws(() => getElements(window.document), /missing element\(s\): #originInput, #originSuggestions/);
  });
});

describe("showError / hideError", () => {
  it("shows the message and hides stale results", () => {
    const { ui } = page();
    ui.results.hidden = false;
    showError(ui, "Bad input");
    assert.equal(ui.errorBox.textContent, "Bad input");
    assert.equal(ui.errorBox.hidden, false);
    assert.equal(ui.results.hidden, true);
  });
  it("clears the screen-reader result announcement", () => {
    const { ui } = page();
    ui.resultsStatus.textContent = "Result: 15 kg";
    showError(ui, "Bad input");
    assert.equal(ui.resultsStatus.textContent, "");
  });
  it("hides the error box", () => {
    const { ui } = page();
    showError(ui, "x");
    hideError(ui);
    assert.equal(ui.errorBox.hidden, true);
  });
});

describe("setWarning", () => {
  it("shows an info note with the info style", () => {
    const { ui } = page();
    setWarning(ui.resultsWarning, { level: "info", text: "ℹ️ note" });
    assert.equal(ui.resultsWarning.hidden, false);
    assert.equal(ui.resultsWarning.textContent, "ℹ️ note");
    assert.equal(ui.resultsWarning.classList.contains("info"), true);
  });
  it("shows a warning without the info style", () => {
    const { ui } = page();
    setWarning(ui.resultsWarning, { level: "info", text: "a" });
    setWarning(ui.resultsWarning, { level: "warning", text: "b" });
    assert.equal(ui.resultsWarning.classList.contains("info"), false);
  });
  it("hides itself for no warning", () => {
    const { ui } = page();
    setWarning(ui.resultsWarning, { level: "info", text: "a" });
    setWarning(ui.resultsWarning, null);
    assert.equal(ui.resultsWarning.hidden, true);
  });
});

describe("createLegItem", () => {
  it("renders icon, mode, detail and total", () => {
    const { doc } = page();
    const li = createLegItem(doc, CAR_LEG);
    assert.equal(li.className, "leg-item");
    assert.equal(li.querySelector(".leg-icon").textContent, "🚗");
    assert.equal(li.querySelector(".leg-mode").textContent, "Car");
    assert.equal(li.querySelector(".leg-detail").textContent, CAR_LEG.detail);
    assert.equal(li.querySelector(".leg-value").textContent, "15 kg CO2e");
    assert.equal(li.querySelector(".leg-sub"), null);
  });
  it("adds the non-CO2 line for a flight", () => {
    const { doc } = page();
    assert.equal(
      createLegItem(doc, FLIGHT_LEG).querySelector(".leg-sub").textContent,
      "of which 28 kg CO2e are non-CO2 effects (contrails, NOx)",
    );
  });
  it("renders external names as text, never as HTML", () => {
    const { doc } = page();
    const li = createLegItem(doc, { ...CAR_LEG, mode: 'Car to <img src=x onerror="alert(1)">' });
    assert.equal(li.querySelector("img"), null);
    assert.match(li.querySelector(".leg-mode").textContent, /<img/);
  });
});

describe("createLegItem accessibility", () => {
  it("hides the decorative icon from screen readers", () => {
    const { doc } = page();
    assert.equal(createLegItem(doc, CAR_LEG).querySelector(".leg-icon").getAttribute("aria-hidden"), "true");
  });
});

describe("createInfoTip", () => {
  it("builds a named button described by its tooltip", () => {
    const { doc } = page();
    const tip = createInfoTip(doc, "x-tip", "About x", "Long <b>explanation</b>");
    assert.equal(tip.tagName, "BUTTON");
    assert.equal(tip.type, "button", "never submits the form");
    assert.equal(tip.className, "info-tip");
    assert.equal(tip.getAttribute("aria-label"), "About x");
    assert.equal(tip.getAttribute("aria-describedby"), "x-tip");
    const bubble = tip.querySelector(".tooltip-bubble");
    assert.equal(bubble.id, "x-tip");
    assert.equal(bubble.getAttribute("role"), "tooltip");
    assert.equal(bubble.textContent, "Long <b>explanation</b>");
    assert.equal(bubble.querySelector("b"), null);
  });
});

describe("setupTooltips", () => {
  function tipPage() {
    const { window, doc } = page();
    const tip = createInfoTip(doc, "t", "About", "Text");
    const other = doc.createElement("button");
    doc.body.append(tip, other);
    setupTooltips(doc);
    const press = (key) => doc.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true }));
    return { window, doc, tip, other, press };
  }

  it("hides the focused tooltip on Escape, keeping focus where it is", () => {
    const { doc, tip, press } = tipPage();
    tip.focus();
    press("Escape");
    assert.ok(tip.classList.contains("tip-dismissed"));
    assert.equal(doc.activeElement, tip);
  });
  it("ignores other keys, and Escape when no tooltip has focus", () => {
    const { tip, other, press } = tipPage();
    tip.focus();
    press("Enter");
    assert.equal(tip.classList.contains("tip-dismissed"), false);
    other.focus();
    press("Escape");
    assert.equal(tip.classList.contains("tip-dismissed"), false);
  });
  it("lets the tooltip show again once focus or the mouse leaves", () => {
    const { window, tip, other, press } = tipPage();
    tip.focus();
    press("Escape");
    other.focus(); // focusout
    assert.equal(tip.classList.contains("tip-dismissed"), false);
    tip.classList.add("tip-dismissed");
    tip.dispatchEvent(new window.MouseEvent("mouseout", { bubbles: true }));
    assert.equal(tip.classList.contains("tip-dismissed"), false);
  });
  it("slides a tooltip back on screen when it's shown by focus or hover", () => {
    const { window, tip } = tipPage();
    const bubble = tip.querySelector(".tooltip-bubble");
    bubble.getBoundingClientRect = () => ({ left: -20, right: 210 });
    tip.focus(); // focusin
    assert.equal(bubble.style.getPropertyValue("--tip-shift"), "28px");
    bubble.getBoundingClientRect = () => ({ left: 10, right: 240 });
    tip.dispatchEvent(new window.MouseEvent("mouseover", { bubbles: true }));
    assert.equal(bubble.style.getPropertyValue("--tip-shift"), "0px");
  });
  it("ignores focus and mouse events elsewhere", () => {
    const { window, doc, other } = tipPage();
    assert.doesNotThrow(() => {
      other.focus();
      other.dispatchEvent(new window.MouseEvent("mouseover", { bubbles: true }));
      other.dispatchEvent(new window.MouseEvent("mouseout", { bubbles: true }));
      doc.dispatchEvent(new window.FocusEvent("focusout"));
    });
  });
});

describe("tooltipShift", () => {
  it("leaves a bubble that fits alone", () => {
    assert.equal(tooltipShift(10, 240, 390), 0);
  });
  it("pushes a bubble off the left edge to the right", () => {
    assert.equal(tooltipShift(-3, 227, 390), 11);
  });
  it("pulls a bubble off the right edge to the left", () => {
    assert.equal(tooltipShift(300, 530, 390), -148);
  });
  it("keeps the left edge visible when the bubble is wider than the screen", () => {
    assert.equal(tooltipShift(20, 400, 300), -12);
  });
  it("takes a custom margin", () => {
    assert.equal(tooltipShift(0, 100, 390, 16), 16);
  });
});

describe("keepTooltipOnScreen", () => {
  it("does nothing for a tip without a bubble", () => {
    const { doc } = page();
    assert.doesNotThrow(() => keepTooltipOnScreen(doc.createElement("button"), 390));
  });
});

describe("renderLegList", () => {
  it("replaces the list with one item per leg", () => {
    const { ui } = page();
    renderLegList(ui.legsList, [CAR_LEG, FLIGHT_LEG]);
    renderLegList(ui.legsList, [CAR_LEG, FLIGHT_LEG]);
    assert.equal(ui.legsList.children.length, 2);
  });
  it("empties the list for no legs", () => {
    const { ui } = page();
    renderLegList(ui.legsList, [CAR_LEG]);
    renderLegList(ui.legsList, []);
    assert.equal(ui.legsList.children.length, 0);
  });
});

describe("treeAbsorbText", () => {
  it("describes the 1-tree case in the singular", () => {
    const text = treeAbsorbText(computeTreeCompensation(235));
    assert.equal(text.lead, "🌳 Plant 1 tree today and this trip is absorbed in about 14 years");
    assert.equal(text.range, "(7–30+)");
    assert.equal(text.tail, ".");
  });
  it("describes the 10-tree case in the plural", () => {
    assert.match(treeAbsorbText(computeTreeCompensation(1562)).lead, /Plant 10 trees today/);
  });
  it("describes the horizon case", () => {
    const text = treeAbsorbText(computeTreeCompensation(15616));
    assert.equal(text.lead, "🌳 It takes about 31 trees");
    assert.equal(text.range, "(17–105)");
    assert.equal(text.tail, " growing for 30 years to absorb this trip.");
  });
});

describe("renderTreeCompensation", () => {
  it("renders the tree-years line and the absorb line", () => {
    const { ui } = page();
    renderTreeCompensation(ui.resultsNote, 235, true);
    assert.equal(ui.resultsNote.hidden, false);
    assert.equal(ui.resultsNote.querySelector("strong").textContent, "9.8 tree-years");
    assert.equal(ui.resultsNote.querySelector(".tree-basis").textContent, "per person");
    const tip = ui.resultsNote.querySelector("button.info-tip");
    assert.equal(tip.getAttribute("aria-label"), "About tree-years");
    assert.equal(tip.getAttribute("aria-describedby"), "treeYearsTip");
    assert.match(ui.resultsNote.querySelector("#treeYearsTip").textContent, /not a certified offset/);
    assert.match(
      ui.resultsNote.querySelector(".tree-absorb-line").textContent,
      /^🌳 Plant 1 tree today .* about 14 years \(7–30\+\)\.$/,
    );
  });
  it('labels a whole-trip figure as "total"', () => {
    const { ui } = page();
    renderTreeCompensation(ui.resultsNote, 1562, false);
    assert.equal(ui.resultsNote.querySelector(".tree-basis").textContent, "total");
  });
  it("hides and empties itself below one tree-year", () => {
    const { ui } = page();
    renderTreeCompensation(ui.resultsNote, 235, true);
    renderTreeCompensation(ui.resultsNote, 5, true);
    assert.equal(ui.resultsNote.hidden, true);
    assert.equal(ui.resultsNote.childNodes.length, 0);
  });
  it("throws on a negative emission", () => {
    const { ui } = page();
    assert.throws(() => renderTreeCompensation(ui.resultsNote, -1, true), RangeError);
  });
});

describe("renderTotal", () => {
  it("shows the total and the per-person figure", () => {
    const { ui } = page();
    renderTotal(ui.resultsTotal, { totalKg: 2000, perPersonKg: 500 });
    assert.equal(ui.resultsTotal.querySelector(".per-person").textContent, "500 kg CO2e per person");
    assert.equal(ui.resultsTotal.lastElementChild.textContent, "2.00 t CO2e");
  });
});

describe("setCarFuelVisibility", () => {
  it("shows and hides the car fuel field", () => {
    const { ui } = page();
    setCarFuelVisibility(ui, false);
    assert.equal(ui.carFuelField.hidden, true);
    setCarFuelVisibility(ui, true);
    assert.equal(ui.carFuelField.hidden, false);
  });
});

describe("renderResults", () => {
  it("fills in the whole results card and plots the trip", () => {
    const { ui } = page();
    const plotted = [];
    renderResults(ui, sampleTrip(), (data) => plotted.push(data));
    assert.equal(ui.results.hidden, false);
    assert.match(
      ui.resultsSummary.textContent,
      /^Amsterdam.* → Rotterdam.* · 1 traveler · 78 km by road \(57 km direct\) · one-way$/,
    );
    assert.equal(ui.legsList.children.length, 1);
    assert.equal(ui.shortTripOptions.hidden, true);
    assert.equal(ui.resultsWarning.hidden, true);
    assert.equal(ui.resultsAlt.hidden, true);
    assert.equal(ui.carFuelField.hidden, false);
    assert.equal(plotted.length, 1);
    assert.equal(plotted[0].points.length, 2);
  });

  it("describes the map and announces the result for screen readers", () => {
    const { ui } = page();
    renderResults(ui, sampleTrip());
    assert.match(ui.mapEmbed.getAttribute("aria-label"), /^Map of the route from Amsterdam.* to Rotterdam/);
    assert.match(ui.resultsStatus.textContent, /^Result: 15 kg CO2e in total, 15 kg CO2e per person\. Amsterdam/);
  });

  it("shows warnings, short-trip options and the greener alternative", () => {
    const { ui } = page();
    renderResults(
      ui,
      sampleTrip({
        warning: { level: "warning", text: "⚠️ careful" },
        shortTripLegs: [{ ...CAR_LEG, mode: "Bus" }],
        alternative: { mode: "train", totalKg: 3, savingsPct: 0.8 },
      }),
    );
    assert.equal(ui.resultsWarning.textContent, "⚠️ careful");
    assert.equal(ui.shortTripOptions.hidden, false);
    assert.equal(ui.shortTripList.children.length, 1);
    assert.match(ui.resultsAlt.textContent, /The train instead of driving .* about 80%/);
    assert.equal(ui.resultsAlt.hidden, false);
  });

  it("hides the car fuel field when no leg uses a car, and works without a plot function", () => {
    const { ui } = page();
    renderResults(ui, sampleTrip({ primaryMode: "train", legs: [{ ...CAR_LEG, mode: "Train" }] }));
    assert.equal(ui.carFuelField.hidden, true);
    assert.equal(ui.results.hidden, false);
  });
});

describe("readTripInput", () => {
  it("reads the form, including the picked places", () => {
    const { ui } = page();
    ui.originInput.selectedPlace = AMSTERDAM;
    ui.destinationInput.selectedPlace = LONDON;
    ui.travelersInput.value = "3";
    ui.modeSelect.value = "train";
    ui.carFuelSelect.value = "diesel";
    ui.tripTypeSelect.value = "oneway";
    assert.deepEqual(readTripInput(ui), {
      origin: AMSTERDAM,
      destination: LONDON,
      travelers: 3,
      mode: "train",
      carFuel: "diesel",
      tripType: "oneway",
    });
  });
  it("reads a fractional or empty traveler count as-is, for validation to reject", () => {
    const { ui } = page();
    ui.travelersInput.value = "2.5";
    assert.equal(readTripInput(ui).travelers, 2.5);
    ui.travelersInput.value = "";
    assert.equal(readTripInput(ui).travelers, 0);
  });
});

describe("handleSubmit", () => {
  function pickPlaces(ui) {
    ui.originInput.selectedPlace = AMSTERDAM;
    ui.destinationInput.selectedPlace = ROTTERDAM;
  }

  it("calculates, renders and returns the trip", async () => {
    const { ui } = page();
    pickPlaces(ui);
    const inputs = [];
    const trip = sampleTrip();
    const result = await handleSubmit(ui, { calculate: async (input) => (inputs.push(input), trip) });
    assert.equal(result, trip);
    assert.equal(inputs[0].origin, AMSTERDAM);
    assert.equal(inputs[0].tripType, "round");
    assert.equal(ui.results.hidden, false);
    assert.equal(ui.errorBox.hidden, true);
  });

  it("disables the button while calculating and restores it after", async () => {
    const { ui } = page();
    pickPlaces(ui);
    let duringCalc;
    await handleSubmit(ui, {
      calculate: async () => {
        duringCalc = [ui.calculateBtn.disabled, ui.calculateBtn.textContent];
        return sampleTrip();
      },
    });
    assert.deepEqual(duringCalc, [true, "Calculating…"]);
    assert.equal(ui.calculateBtn.disabled, false);
    assert.equal(ui.calculateBtn.textContent, "Calculate");
  });

  it("shows a validation error without calculating", async () => {
    const { ui } = page();
    let called = false;
    const result = await handleSubmit(ui, { calculate: async () => (called = true) });
    assert.equal(result, null);
    assert.equal(called, false);
    assert.match(ui.errorBox.textContent, /pick an origin/);
  });

  it("shows a friendly error and restores the button when the calculation throws", async (t) => {
    const { ui } = page();
    pickPlaces(ui);
    t.mock.method(console, "error", () => {});
    const result = await handleSubmit(ui, {
      calculate: async () => {
        throw new Error("boom");
      },
    });
    assert.equal(result, null);
    assert.match(ui.errorBox.textContent, /Something went wrong/);
    assert.equal(ui.results.hidden, true);
    assert.equal(ui.calculateBtn.disabled, false);
    assert.equal(console.error.mock.callCount(), 1);
  });

  it("clears a previous error on a new submission", async () => {
    const { ui } = page();
    showError(ui, "old");
    pickPlaces(ui);
    await handleSubmit(ui, { calculate: async () => sampleTrip() });
    assert.equal(ui.errorBox.hidden, true);
  });
});

describe("initApp", () => {
  it("wires the form submit to the calculation", async () => {
    const { window, doc } = page();
    const plotted = [];
    const ui = initApp(doc, {
      calculate: async () => sampleTrip(),
      plot: (d) => plotted.push(d),
      search: async () => [],
    });
    ui.originInput.selectedPlace = AMSTERDAM;
    ui.destinationInput.selectedPlace = ROTTERDAM;
    const event = new window.Event("submit", { cancelable: true });
    ui.form.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
    await sleep(10);
    assert.equal(ui.results.hidden, false);
    assert.equal(plotted.length, 1);
  });

  it("hides the car fuel field for train and ferry", () => {
    const { window, doc } = page();
    const ui = initApp(doc, { search: async () => [] });
    for (const [mode, hidden] of [
      ["train", true],
      ["ferry", true],
      ["car", false],
      ["flight", false],
      ["auto", false],
    ]) {
      ui.modeSelect.value = mode;
      ui.modeSelect.dispatchEvent(new window.Event("change"));
      assert.equal(ui.carFuelField.hidden, hidden, mode);
    }
  });

  it("sets up live search on both place inputs", async () => {
    const { window, doc } = page();
    const queries = [];
    const ui = initApp(doc, { search: async (q) => (queries.push(q), []) });
    for (const input of [ui.originInput, ui.destinationInput]) {
      input.value = "Delft";
      input.dispatchEvent(new window.Event("input"));
    }
    await sleep(450);
    assert.deepEqual(queries, ["Delft", "Delft"]);
  });

  it("throws on a page without the form", () => {
    const { window } = createDom();
    assert.throws(() => initApp(window.document), /missing element/);
  });
});
