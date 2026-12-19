// ---- Eval framework ---------------------------------------------------
// Exercises the real pipeline (live geocoding + routing + airport lookup,
// via the same modules the app uses) against known scenarios, so a change to
// the calculation model can be checked for regressions on real-world
// itineraries — not just unit-level math. Two of these scenarios document
// bugs reported directly against the app; the rest guard fixes already made
// so they don't silently regress.

import { formatAbsorbYears, formatTreeMagnitude } from "./src/format.js";
import { fetchWithTimeout } from "./src/http.js";
import { buildPlaceSearchUrl, GEOCODE_TIMEOUT_MS, parsePhotonResponse } from "./src/places.js";
import { computeTreeCompensation } from "./src/trees.js";
import { calculateTrip } from "./src/trip.js";

function pass(message) {
  return { ok: true, message };
}
function fail(message) {
  return { ok: false, message };
}

const GEOCODE_ATTEMPTS = 3;
const GEOCODE_RETRY_DELAY_MS = 3000;

// Photon is a fair-use public service and sometimes refuses or stalls a
// request from shared CI runners. The app's searchPlaces() swallows that
// into "no suggestions", which hid the cause in CI; here a failed lookup is
// retried with backoff and, if it keeps failing, reported with its reason.
async function geocode(query) {
  let lastError;
  for (let attempt = 1; attempt <= GEOCODE_ATTEMPTS; attempt++) {
    try {
      // Retries must wait for the previous attempt, so awaiting in the loop is the point.
      const places = parsePhotonResponse(
        // eslint-disable-next-line no-await-in-loop
        await fetchWithTimeout(buildPlaceSearchUrl(query), {
          timeoutMs: GEOCODE_TIMEOUT_MS,
          headers: { Accept: "application/json" },
        }),
      );
      if (places.length) return places;
      lastError = new Error("Photon returned no places");
    } catch (err) {
      lastError = err;
    }
    if (attempt < GEOCODE_ATTEMPTS) {
      // eslint-disable-next-line no-await-in-loop
      await new Promise((resolve) => {
        setTimeout(resolve, GEOCODE_RETRY_DELAY_MS * attempt);
      });
    }
  }
  throw new Error(`No geocoding result for "${query}" after ${GEOCODE_ATTEMPTS} attempts: ${lastError}`);
}

// Geocodes both queries (first result, like picking the top suggestion) and
// runs the exact same calculation the app runs for a submission.
async function runTrip(originQuery, destinationQuery, opts = {}) {
  // One after the other, not in parallel, to stay gentle on Photon.
  const originResults = await geocode(originQuery);
  const destinationResults = await geocode(destinationQuery);

  return calculateTrip({
    origin: originResults[0],
    destination: destinationResults[0],
    travelers: opts.travelers || 1,
    mode: opts.mode || "auto",
    carFuel: opts.carFuel || "unknown",
    tripType: opts.tripType || "oneway",
  });
}

const SCENARIOS = [
  {
    id: "no-fictitious-ferry-amsterdam-london",
    description:
      'Reported bug: Amsterdam → London (auto) came out as train + ferry, but a direct train (Eurostar) exists. The Channel Tunnel\'s car shuttle ("Le Shuttle") must not be mistaken for a passenger ferry leg.',
    async run() {
      const ctx = await runTrip("Amsterdam, Netherlands", "London, United Kingdom", { mode: "auto" });
      if (ctx.primaryMode !== "train") return fail(`expected mode "train", got "${ctx.primaryMode}"`);
      const ferryLeg = ctx.legs.find((l) => l.mode === "Ferry");
      if (ferryLeg) return fail(`unexpected Ferry leg (${ferryLeg.distanceKm.toFixed(0)} km) alongside the train`);
      if (ctx.warning && /local hop/i.test(ctx.warning.text))
        return fail(`539 km Eurostar route shouldn't get the short-local-hop caveat: "${ctx.warning.text}"`);
      return pass(`train only, ${ctx.legs[0].distanceKm.toFixed(0)} km`);
    },
  },
  {
    id: "car-mode-still-uses-shuttle-ferry",
    description:
      "Control case: this OSRM instance's car-routing graph has essentially no real sea-ferry coverage outside the Channel Tunnel shuttle, so the only verifiable control case is that Car mode still treats Le Shuttle as a real leg — confirming the train-mode fix didn't blanket-disable ferry detection.",
    async run() {
      const ctx = await runTrip("Amsterdam, Netherlands", "London, United Kingdom", { mode: "car" });
      const ferryLeg = ctx.legs.find((l) => l.mode === "Ferry");
      if (!ferryLeg)
        return fail(`expected a Ferry leg for a driver, got modes [${ctx.legs.map((l) => l.mode).join(", ")}]`);
      if (!ferryLeg.detail.includes("passenger with car"))
        return fail(`expected a "passenger with car" ferry leg, got: ${ferryLeg.detail}`);
      return pass(`car + shuttle ferry (${ferryLeg.distanceKm.toFixed(0)} km)`);
    },
  },
  {
    id: "coach-to-london-through-tunnel",
    description:
      "Bus mode: Amsterdam → London is a long-distance coach trip (coach factor, not the city-bus one), and the Channel Tunnel shuttle is costed as part of the road, not as a separate ferry leg.",
    async run() {
      const ctx = await runTrip("Amsterdam, Netherlands", "London, United Kingdom", { mode: "bus" });
      if (ctx.primaryMode !== "bus") return fail(`expected mode "bus", got "${ctx.primaryMode}"`);
      const modes = ctx.legs.map((l) => l.mode);
      if (modes.join() !== "Coach") return fail(`expected a single Coach leg, got [${modes.join(", ")}]`);
      return pass(`one coach leg, ${ctx.legs[0].distanceKm.toFixed(0)} km`);
    },
  },
  {
    id: "long-drive-offers-a-greener-ground-alternative",
    description:
      "With the bus in the comparison, a long drive (Amsterdam → Paris by car) must still get a greener alternative suggested, and Auto must never pick the bus by itself.",
    async run() {
      const car = await runTrip("Amsterdam, Netherlands", "Paris, France", { mode: "car" });
      if (!car.alternative) return fail("expected a greener alternative to driving, got none");
      if (!["bus", "train"].includes(car.alternative.mode))
        return fail(`expected bus or train as the alternative, got "${car.alternative.mode}"`);
      const auto = await runTrip("Amsterdam, Netherlands", "Paris, France", { mode: "auto" });
      if (auto.primaryMode === "bus") return fail("Auto picked the bus");
      return pass(`alternative: ${car.alternative.mode}; auto: ${auto.primaryMode}`);
    },
  },
  {
    id: "short-local-train-gets-caveat",
    description:
      "Reported bug: Wierden → Dwingeloo (manual Train) presents as a plain train option, but no direct line connects these two small towns. The app has no way to verify that, so it must say so rather than imply a confirmed route.",
    async run() {
      const ctx = await runTrip("Wierden, Netherlands", "Dwingeloo, Netherlands", { mode: "train" });
      if (ctx.primaryMode !== "train") return fail(`expected mode "train", got "${ctx.primaryMode}"`);
      if (!ctx.warning) return fail("expected a caveat about an unverified rail connection, got none");
      if (!/station|line|rail/i.test(ctx.warning.text))
        return fail(`warning shown but doesn't mention the rail-distance caveat: "${ctx.warning.text}"`);
      return pass(`caveat shown: "${ctx.warning.text}"`);
    },
  },
  {
    id: "real-road-distance-not-straight-line",
    description: "Rotterdam → Antwerp (auto car) should use the real routed road distance, not straight-line.",
    async run() {
      const ctx = await runTrip("Rotterdam, Netherlands", "Antwerp, Belgium", { mode: "auto" });
      if (ctx.primaryMode !== "car") return fail(`expected mode "car", got "${ctx.primaryMode}"`);
      const leg = ctx.legs[0];
      if (leg.distanceKm < ctx.straightLineKm + 5)
        return fail(
          `road distance (${leg.distanceKm.toFixed(0)} km) looks like straight-line (${ctx.straightLineKm.toFixed(
            0,
          )} km), not a real route`,
        );
      return pass(`${leg.distanceKm.toFixed(0)} km road vs ${ctx.straightLineKm.toFixed(0)} km direct`);
    },
  },
  {
    id: "no-fictitious-airport",
    description:
      'Wierden → Marrakesh (auto flight) must resolve a real scheduled airport near Wierden, not a glider field like "Vliegveld Salland".',
    async run() {
      const ctx = await runTrip("Wierden, Netherlands", "Marrakesh, Morocco", { mode: "auto" });
      if (ctx.primaryMode !== "flight") return fail(`expected mode "flight", got "${ctx.primaryMode}"`);
      if (ctx.airportLookupFailed) return fail("airport lookup failed entirely");
      const transferLeg = ctx.legs.find((l) => l.mode.startsWith("Car to"));
      if (!transferLeg) return fail("no airport-transfer leg found");
      if (/salland/i.test(transferLeg.mode))
        return fail(`resolved a known-bad non-commercial airfield: ${transferLeg.mode}`);
      return pass(`routes via: ${transferLeg.mode.replace("Car to ", "")}`);
    },
  },
  {
    id: "five-travelers-share-one-car",
    description: "5 travelers on a short car trip should still be 1 car (seats 5 per car), not 2.",
    async run() {
      const ctx = await runTrip("Rotterdam, Netherlands", "Antwerp, Belgium", { mode: "car", travelers: 5 });
      const leg = ctx.legs[0];
      if (!/\b1 car\b/.test(leg.detail)) return fail(`expected "1 car" in detail, got: ${leg.detail}`);
      return pass(leg.detail);
    },
  },
  {
    id: "round-trip-doubles-total",
    description: "A round trip should be exactly double the one-way total for the same route and mode.",
    async run() {
      const oneWay = await runTrip("Rotterdam, Netherlands", "Antwerp, Belgium", { mode: "car", tripType: "oneway" });
      const roundTrip = await runTrip("Rotterdam, Netherlands", "Antwerp, Belgium", { mode: "car", tripType: "round" });
      const ratio = roundTrip.totalKg / oneWay.totalKg;
      if (Math.abs(ratio - 2) > 0.01)
        return fail(
          `round trip (${roundTrip.totalKg.toFixed(1)} kg) isn't 2x one-way (${oneWay.totalKg.toFixed(1)} kg)`,
        );
      return pass(`${oneWay.totalKg.toFixed(1)} kg one-way → ${roundTrip.totalKg.toFixed(1)} kg round trip`);
    },
  },
  {
    id: "train-across-sea-gets-accurate-caveat",
    description:
      'Reported bug: Wierden → Dublin (manual Train) showed the generic "can\'t confirm a direct line, especially for a short, local hop" caveat, implying a plain train ride — but Ireland has no rail link at all, only a real ferry crossing (via the UK). The caveat must reflect that, not the local-hop wording.',
    async run() {
      const ctx = await runTrip("Wierden, Netherlands", "Dublin, Ireland", { mode: "train" });
      if (ctx.primaryMode !== "train") return fail(`expected mode "train", got "${ctx.primaryMode}"`);
      const ferryLeg = ctx.legs.find((l) => l.mode === "Ferry");
      if (!ferryLeg)
        return fail(
          `expected a real Ferry leg for the Irish Sea crossing, got modes [${ctx.legs.map((l) => l.mode).join(", ")}]`,
        );
      if (!ctx.warning) return fail("expected a caveat explaining the sea crossing, got none");
      if (/local hop/i.test(ctx.warning.text))
        return fail(
          `got the misleading short-local-hop caveat for a route that needs a real ferry crossing: "${ctx.warning.text}"`,
        );
      if (!/sea crossing|ferry/i.test(ctx.warning.text))
        return fail(`caveat shown but doesn't mention the sea crossing: "${ctx.warning.text}"`);
      return pass(`ferry leg (${ferryLeg.distanceKm.toFixed(0)} km) + caveat: "${ctx.warning.text}"`);
    },
  },
  {
    id: "implausible-ferry-is-flagged",
    description:
      "Wierden → Barcelona by Ferry is a geographic impossibility and must be flagged, not silently computed.",
    async run() {
      const ctx = await runTrip("Wierden, Netherlands", "Barcelona, Spain", { mode: "ferry" });
      if (!ctx.warning || ctx.warning.level !== "warning")
        return fail(`expected a warning-level caveat, got: ${ctx.warning ? JSON.stringify(ctx.warning) : "none"}`);
      return pass(`warned: "${ctx.warning.text}"`);
    },
  },
  {
    id: "tree-compensation-below-threshold",
    description:
      "Per the tree-years/years-to-absorb model: below 24 kg CO2e (< 1 tree-year at the central rate) the compensation line must not show at all.",
    async run() {
      for (const kg of [1.3, 13, 23.9]) {
        const result = computeTreeCompensation(kg);
        if (result !== null) return fail(`expected null for ${kg} kg, got: ${JSON.stringify(result)}`);
      }
      return pass("null for 1.3, 13 and 23.9 kg");
    },
  },
  {
    id: "tree-compensation-one-tree-case",
    description:
      'Worked example (Barcelona, flight + train, 235 kg CO2e per person): should hit the "1 tree" rule with tree-years ≈9.8 (5.9–23.5) and ≈14 years (7–30+) to absorb.',
    async run() {
      const result = computeTreeCompensation(235);
      if (!result) return fail("expected a result, got null");
      if (result.mode !== "fixed" || result.trees !== 1)
        return fail(`expected the 1-tree case, got mode=${result.mode} trees=${JSON.stringify(result.trees)}`);
      const treeYears = formatTreeMagnitude(result.treeYears.mid);
      if (treeYears !== "9.8") return fail(`expected 9.8 tree-years, got ${treeYears}`);
      const years = formatAbsorbYears(result.years.mid);
      const favourable = formatAbsorbYears(result.years.favourable);
      const unfavourable = formatAbsorbYears(result.years.unfavourable);
      if (years !== "14" || favourable !== "7" || unfavourable !== "30+")
        return fail(`expected 14 years (7–30+), got ${years} years (${favourable}–${unfavourable})`);
      return pass(`${treeYears} tree-years, 1 tree: about ${years} years (${favourable}–${unfavourable})`);
    },
  },
  {
    id: "tree-compensation-ten-trees-case",
    description:
      'Worked example (Amsterdam → Bangkok, one way, 1,562 kg CO2e): should hit the "10 trees" rule with tree-years ≈65 (39–156) and ≈9 years (5–30+) to absorb.',
    async run() {
      const result = computeTreeCompensation(1562);
      if (!result) return fail("expected a result, got null");
      if (result.mode !== "fixed" || result.trees !== 10)
        return fail(`expected the 10-tree case, got mode=${result.mode} trees=${JSON.stringify(result.trees)}`);
      const treeYears = formatTreeMagnitude(result.treeYears.mid);
      if (treeYears !== "65") return fail(`expected 65 tree-years, got ${treeYears}`);
      const years = formatAbsorbYears(result.years.mid);
      const favourable = formatAbsorbYears(result.years.favourable);
      const unfavourable = formatAbsorbYears(result.years.unfavourable);
      if (years !== "9" || favourable !== "5" || unfavourable !== "30+")
        return fail(`expected 9 years (5–30+), got ${years} years (${favourable}–${unfavourable})`);
      return pass(`${treeYears} tree-years, 10 trees: about ${years} years (${favourable}–${unfavourable})`);
    },
  },
  {
    id: "tree-compensation-horizon-case",
    description:
      'Worked example (Bangkok, family of 5, return total, 15,616 kg CO2e): neither 1 nor 10 trees reach the 30-year horizon, so it should fall back to "trees for 30 years" ≈31 (17–105).',
    async run() {
      const result = computeTreeCompensation(15616);
      if (!result) return fail("expected a result, got null");
      if (result.mode !== "horizon") return fail(`expected the horizon case, got mode=${result.mode}`);
      if (result.trees.mid !== 31 || result.trees.favourable !== 17 || result.trees.unfavourable !== 105)
        return fail(
          `expected 31 trees (17–105), got ${result.trees.mid} (${result.trees.favourable}–${result.trees.unfavourable})`,
        );
      return pass(`${result.trees.mid} trees (${result.trees.favourable}–${result.trees.unfavourable}) for 30 years`);
    },
  },
];

// ---- Runner UI ------------------------------------------------------------
const list = /** @type {HTMLElement} */ (document.getElementById("evalResults"));
const summary = /** @type {HTMLElement} */ (document.getElementById("evalSummary"));
const runBtn = /** @type {HTMLButtonElement} */ (document.getElementById("runEvalsBtn"));

async function runAllEvals() {
  list.replaceChildren();
  summary.textContent = "Running…";
  runBtn.disabled = true;

  let passed = 0;
  for (const scenario of SCENARIOS) {
    const item = document.createElement("li");
    item.className = "eval-item eval-pending";
    const cell = (className, text) => {
      const element = document.createElement("div");
      element.className = className;
      element.textContent = text;
      return element;
    };
    const resultCell = cell("eval-result", "Running…");
    item.append(cell("eval-id", scenario.id), cell("eval-desc", scenario.description), resultCell);
    list.appendChild(item);

    let result;
    try {
      // One scenario at a time, on purpose: running them in parallel bursts
      // the live public APIs and gets rate-limited.
      // eslint-disable-next-line no-await-in-loop
      result = await scenario.run();
    } catch (err) {
      result = fail(`threw: ${err.message || err}`);
    }

    item.classList.remove("eval-pending");
    item.classList.add(result.ok ? "eval-pass" : "eval-fail");
    resultCell.textContent = `${result.ok ? "✅ PASS" : "❌ FAIL"} — ${result.message}`;
    if (result.ok) passed++;
  }

  summary.textContent = `${passed} / ${SCENARIOS.length} passed`;
  summary.className = passed === SCENARIOS.length ? "eval-summary-pass" : "eval-summary-fail";
  runBtn.disabled = false;
}

runBtn.addEventListener("click", runAllEvals);
