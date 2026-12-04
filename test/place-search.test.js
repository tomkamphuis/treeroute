import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BLUR_CLOSE_DELAY_MS, setupPlaceSearch } from "../src/place-search.js";
import { createDom } from "./helpers.js";

const PLACES = [
  { label: "Amsterdam, Noord-Holland, Nederland", lat: 52.37, lon: 4.89 },
  { label: "Amsterdam, New York, United States", lat: 42.94, lon: -74.19 },
];

function setup({ search = async () => PLACES, debounceMs = 5, minChars = 3 } = {}) {
  const { window } = createDom('<input id="q" /><div id="box"></div>');
  const doc = window.document;
  const input = doc.getElementById("q");
  const box = doc.getElementById("box");
  const calls = [];
  setupPlaceSearch(input, box, {
    search: async (query) => {
      calls.push(query);
      return search(query);
    },
    debounceMs,
    minChars,
  });
  const type = (value) => {
    input.value = value;
    input.dispatchEvent(new window.Event("input"));
  };
  const key = (k) => {
    const event = new window.KeyboardEvent("keydown", { key: k, cancelable: true });
    input.dispatchEvent(event);
    return event;
  };
  const items = () => [...box.querySelectorAll(".suggestion-item")].map((el) => el.textContent);
  const message = () => box.querySelector(".suggestion-empty")?.textContent ?? null;
  const isOpen = () => box.classList.contains("open");
  return { window, input, box, calls, type, key, items, message, isOpen };
}

const settle = () => sleep(30);

describe("setupPlaceSearch", () => {
  it("throws without an input or suggestions box", () => {
    assert.throws(() => setupPlaceSearch(null, {}), TypeError);
    const { input } = setup();
    assert.throws(() => setupPlaceSearch(input, null), TypeError);
  });

  it("starts with no selected place and returns the input", () => {
    const { input } = setup();
    assert.equal(input.selectedPlace, null);
  });

  it("does nothing below the minimum query length", async () => {
    const { type, calls, isOpen } = setup();
    type("Am");
    await settle();
    assert.deepEqual(calls, []);
    assert.equal(isOpen(), false);
  });

  it('shows "Searching…" right away, then the results', async () => {
    const { type, message, items, isOpen } = setup();
    type("Amst");
    assert.equal(message(), "Searching…");
    assert.equal(isOpen(), true);
    await settle();
    assert.deepEqual(
      items(),
      PLACES.map((p) => p.label),
    );
  });

  it("searches with the trimmed query", async () => {
    const { type, calls } = setup();
    type("  Amst  ");
    await settle();
    assert.deepEqual(calls, ["Amst"]);
  });

  it("debounces fast typing into a single search", async () => {
    const { type, calls } = setup({ debounceMs: 20 });
    type("Ams");
    type("Amst");
    type("Amste");
    await sleep(50);
    assert.deepEqual(calls, ["Amste"]);
  });

  it("ignores a slow, outdated response once the user typed on", async () => {
    let release;
    const slow = new Promise((resolve) => {
      release = resolve;
    });
    const { type, items } = setup({ search: (q) => (q === "Ams" ? slow : Promise.resolve([PLACES[1]])) });
    type("Ams");
    await settle(); // "Ams" search is now in flight
    type("Amsterdam");
    await settle();
    release([PLACES[0]]);
    await settle();
    assert.deepEqual(items(), [PLACES[1].label]);
  });

  it("drops an in-flight response after the query is cleared", async () => {
    let release;
    const { type, isOpen } = setup({
      search: () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    });
    type("Amst");
    await settle();
    type("");
    release(PLACES);
    await settle();
    assert.equal(isOpen(), false);
  });

  it('shows "No matching place found" for no results', async () => {
    const { type, message } = setup({ search: async () => [] });
    type("Xyzzy");
    await settle();
    assert.equal(message(), "No matching place found");
  });

  it("treats a failing search as no results", async () => {
    const { type, message } = setup({
      search: async () => {
        throw new Error("network down");
      },
    });
    type("Amst");
    await settle();
    assert.equal(message(), "No matching place found");
  });

  it("selects a suggestion on mousedown", async () => {
    const { window, type, box, input, isOpen } = setup();
    type("Amst");
    await settle();
    const event = new window.MouseEvent("mousedown", { cancelable: true });
    box.querySelectorAll(".suggestion-item")[1].dispatchEvent(event);
    assert.equal(event.defaultPrevented, true, "keeps focus in the input");
    assert.equal(input.value, PLACES[1].label);
    assert.equal(input.selectedPlace, PLACES[1]);
    assert.equal(isOpen(), false);
  });

  it("forgets the selection as soon as the user types again", async () => {
    const { type, key, input } = setup();
    type("Amst");
    await settle();
    key("Enter");
    assert.ok(input.selectedPlace);
    type("Amsterdam!");
    assert.equal(input.selectedPlace, null);
  });

  it("moves the highlight with the arrow keys, wrapping around", async () => {
    const { type, key, box } = setup();
    const active = () =>
      [...box.querySelectorAll(".suggestion-item")].findIndex((el) => el.classList.contains("active"));
    type("Amst");
    await settle();
    assert.equal(active(), -1);
    assert.equal(key("ArrowDown").defaultPrevented, true);
    assert.equal(active(), 0);
    key("ArrowDown");
    assert.equal(active(), 1);
    key("ArrowDown");
    assert.equal(active(), 0);
    key("ArrowUp");
    assert.equal(active(), 1);
  });

  it("selects the highlighted suggestion with Enter", async () => {
    const { type, key, input } = setup();
    type("Amst");
    await settle();
    key("ArrowDown");
    key("ArrowDown");
    assert.equal(key("Enter").defaultPrevented, true);
    assert.equal(input.selectedPlace, PLACES[1]);
  });

  it("selects the first suggestion with Enter when nothing is highlighted", async () => {
    const { type, key, input } = setup();
    type("Amst");
    await settle();
    key("Enter");
    assert.equal(input.selectedPlace, PLACES[0]);
  });

  it("closes with Escape", async () => {
    const { type, key, isOpen } = setup();
    type("Amst");
    await settle();
    key("Escape");
    assert.equal(isOpen(), false);
  });

  it("ignores other keys", async () => {
    const { type, key, isOpen, input } = setup();
    type("Amst");
    await settle();
    assert.equal(key("a").defaultPrevented, false);
    assert.equal(isOpen(), true);
    assert.equal(input.selectedPlace, null);
  });

  it("ignores keys while closed or without results", async () => {
    const { type, key, input } = setup({ search: async () => [] });
    assert.equal(key("Enter").defaultPrevented, false);
    type("Xyzzy");
    await settle();
    assert.equal(key("ArrowDown").defaultPrevented, false);
    assert.equal(input.selectedPlace, null);
  });

  it("closes shortly after the input loses focus", async () => {
    const { window, type, input, isOpen } = setup();
    type("Amst");
    await settle();
    input.dispatchEvent(new window.Event("blur"));
    assert.equal(isOpen(), true, "stays open long enough for a click to land");
    await sleep(BLUR_CLOSE_DELAY_MS + 20);
    assert.equal(isOpen(), false);
  });

  it("renders labels as text, never as HTML", async () => {
    const { type, box } = setup({ search: async () => [{ label: '<img src=x onerror="alert(1)">', lat: 0, lon: 0 }] });
    type("evil");
    await settle();
    assert.equal(box.querySelector("img"), null);
    assert.equal(box.querySelector(".suggestion-item").textContent, '<img src=x onerror="alert(1)">');
  });
});
