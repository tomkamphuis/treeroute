// Shared test helpers: a scriptable fetch stub and a jsdom document.
import { JSDOM } from "jsdom";

// Replaces globalThis.fetch for one test. `handler(url, init)` returns a
// response spec ({ status, json, text }) or throws to simulate a network
// error. Returns { calls, restore }.
export function stubFetch(t, handler) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const spec = await handler(String(url), init);
    const status = spec.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => {
        if (spec.json instanceof Error) throw spec.json;
        return spec.json;
      },
      text: async () => spec.text ?? JSON.stringify(spec.json),
    };
  };
  const restore = () => {
    globalThis.fetch = original;
  };
  t.after(restore);
  return { calls, restore };
}

// A fetch that never resolves until its AbortSignal fires (for timeouts).
export function hangingFetch(t) {
  const original = globalThis.fetch;
  globalThis.fetch = (url, init = {}) =>
    new Promise((_, reject) => {
      init.signal?.addEventListener("abort", () => {
        const err = new Error("The operation was aborted");
        err.name = "AbortError";
        reject(err);
      });
    });
  t.after(() => {
    globalThis.fetch = original;
  });
}

export function createDom(html = "<!doctype html><html><body></body></html>") {
  return new JSDOM(html, { pretendToBeVisual: true });
}

// The app's index.html form + results markup, trimmed to what app.js needs.
export const APP_HTML = `<!doctype html><html><body>
  <form id="tripForm">
    <input id="originInput" /><div id="originSuggestions"></div>
    <input id="destinationInput" /><div id="destinationSuggestions"></div>
    <input id="travelersInput" value="1" />
    <select id="modeSelect">
      <option value="auto" selected>Auto</option><option value="car">Car</option>
      <option value="train">Train</option><option value="ferry">Ferry</option><option value="flight">Flight</option>
    </select>
    <div id="carFuelField"><select id="carFuelSelect"><option value="unknown" selected>Unknown</option><option value="diesel">Diesel</option></select></div>
    <select id="tripTypeSelect"><option value="round" selected>Round</option><option value="oneway">One-way</option></select>
    <div id="errorBox" hidden></div>
    <button type="submit" id="calculateBtn">Calculate</button>
  </form>
  <section id="results" hidden>
    <p id="resultsWarning" hidden></p>
    <div id="resultsSummary"></div>
    <div id="resultsNote"></div>
    <ul id="legsList"></ul>
    <div id="shortTripOptions" hidden><ul id="shortTripList"></ul></div>
    <div id="resultsTotal"></div>
    <p id="resultsAlt" hidden></p>
  </section>
</body></html>`;

export const AMSTERDAM = { label: "Amsterdam, Noord-Holland, Nederland", lat: 52.3731, lon: 4.8925, countryCode: "NL" };
export const ROTTERDAM = { label: "Rotterdam, Zuid-Holland, Nederland", lat: 51.9225, lon: 4.4792, countryCode: "NL" };
export const LONDON = { label: "London, England, United Kingdom", lat: 51.5074, lon: -0.1278, countryCode: "GB" };
export const BANGKOK = { label: "Bangkok, Thailand", lat: 13.7563, lon: 100.5018, countryCode: "TH" };

// OSRM /route response with the given total and ferry steps.
export function osrmRoute(distanceM, ferrySteps = []) {
  return {
    code: "Ok",
    routes: [
      {
        distance: distanceM,
        legs: [{ steps: [{ mode: "driving", distance: distanceM, name: "A1" }, ...ferrySteps.map((s) => ({ mode: "ferry", ...s }))] }],
      },
    ],
  };
}
