// Accessibility audit: runs axe-core (WCAG 2.2 A/AA + best practices) on
// the real page in a headless browser, in every state a visitor can reach —
// empty form, open suggestions, "no match", validation error, car and
// flight results — at desktop and phone width. Fails on any violation.
//
// axe can't tell whether a widget *behaves* accessibly (it passed even
// before the place search was a proper combobox), so a keyboard-only
// walk-through then checks what a screen reader user would get: roles,
// names, the highlighted option, and the announcements.
//
// Every state is also checked for reflow (WCAG 1.4.10): nothing may stick
// out sideways, down to a 320px-wide phone.
//
// Place search and routing are answered with canned responses, so the
// audit is deterministic and never depends on the live services (the evals
// cover those).
import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";
import { startStaticServer } from "./static-server.mjs";

const PORT = 8797;
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const VIEWPORTS = {
  desktop: { width: 1280, height: 900 },
  phone: { width: 390, height: 844 },
  "small phone": { width: 320, height: 640 },
};

const PLACES = {
  amsterdam: {
    name: "Amsterdam",
    state: "North Holland",
    country: "Netherlands",
    countrycode: "NL",
    lon: 4.8925,
    lat: 52.3731,
  },
  rotterdam: {
    name: "Rotterdam",
    state: "South Holland",
    country: "Netherlands",
    countrycode: "NL",
    lon: 4.4792,
    lat: 51.9225,
  },
  bangkok: { name: "Bangkok", country: "Thailand", countrycode: "TH", lon: 100.5018, lat: 13.7563 },
};

function photonResponse(query) {
  const q = query.toLowerCase();
  const features = Object.entries(PLACES)
    .filter(([key]) => key.startsWith(q.slice(0, 3)))
    .map(([, { lon, lat, ...properties }]) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [lon, lat] },
      properties: { ...properties, osm_key: "place", osm_value: "city" },
    }));
  return { type: "FeatureCollection", features };
}

const OSRM_ROUTE = {
  code: "Ok",
  routes: [{ distance: 78000, legs: [{ steps: [{ mode: "driving", distance: 78000, name: "A4" }] }] }],
};

async function mockServices(page) {
  await page.route("https://photon.komoot.io/**", (route) => {
    const q = new URL(route.request().url()).searchParams.get("q") ?? "";
    return route.fulfill({ json: photonResponse(q) });
  });
  await page.route("https://router.project-osrm.org/**", (route) => route.fulfill({ json: OSRM_ROUTE }));
}

async function pickPlace(page, inputSelector, query) {
  await page.fill(inputSelector, query);
  await page.waitForSelector(`${inputSelector} ~ .suggestions .suggestion-item`);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
}

async function calculate(page, from, to, mode, { travelers = 1, tripType = "round" } = {}) {
  await page.goto(`http://localhost:${PORT}/`);
  await pickPlace(page, "#originInput", from);
  await pickPlace(page, "#destinationInput", to);
  await page.selectOption("#modeSelect", mode);
  await page.fill("#travelersInput", String(travelers));
  await page.selectOption("#tripTypeSelect", tripType);
  await page.click("#calculateBtn");
  await page.waitForSelector("#results:not([hidden])");
}

// What sticks out past the right edge, in CSS px (0 = fits). body has
// overflow-x: hidden, which hides the scrollbar in Chromium but not on iOS
// Safari, so it's lifted while measuring to see what a phone would scroll.
async function horizontalOverflow(page) {
  return page.evaluate(() => {
    const { body, documentElement } = globalThis.document; // runs in the page
    const before = body.style.overflowX;
    body.style.overflowX = "visible";
    const overflow = documentElement.scrollWidth - documentElement.clientWidth;
    body.style.overflowX = before;
    return overflow;
  });
}

// Each state: a name and the steps that bring a fresh page into it.
/** @type {[string, (page: import("playwright").Page) => Promise<unknown>][]} */
const STATES = [
  ["empty form", (page) => page.goto(`http://localhost:${PORT}/`)],
  [
    "suggestions open, one highlighted",
    async (page) => {
      await page.goto(`http://localhost:${PORT}/`);
      await page.fill("#originInput", "Amsterdam");
      await page.waitForSelector("#originSuggestions .suggestion-item");
      await page.keyboard.press("ArrowDown");
    },
  ],
  [
    "no matching place",
    async (page) => {
      await page.goto(`http://localhost:${PORT}/`);
      await page.fill("#originInput", "Xyzzy");
      await page.waitForSelector("#originSuggestions .suggestion-empty:text('No matching place found')");
    },
  ],
  [
    "validation error",
    async (page) => {
      await page.goto(`http://localhost:${PORT}/`);
      await page.click("#calculateBtn");
      await page.waitForSelector("#errorBox:not([hidden])");
    },
  ],
  ["car results", (page) => calculate(page, "Amsterdam", "Rotterdam", "car")],
  ["flight results", (page) => calculate(page, "Amsterdam", "Bangkok", "flight")],
  // The longest itinerary text: a family's round trip, in tonnes.
  [
    "round-trip flight results, 4 travelers",
    (page) => calculate(page, "Amsterdam", "Bangkok", "flight", { travelers: 4 }),
  ],
];

// A keyboard-only trip through the page, checking what assistive
// technology sees at each step. Throws (via assert) on the first problem.
async function checkKeyboardAndScreenReaderFlow(page) {
  await page.goto(`http://localhost:${PORT}/`);
  const from = page.getByRole("combobox", { name: "From" });
  const to = page.getByRole("combobox", { name: "To" });
  assert.equal(await from.getAttribute("aria-expanded"), "false");

  // Validation errors are announced.
  await page.getByRole("button", { name: "Calculate" }).press("Enter");
  assert.match(await page.getByRole("alert").textContent(), /pick an origin/);

  // Suggestions: a listbox of options, the count announced, the
  // highlighted option exposed through aria-activedescendant.
  await from.focus();
  await page.keyboard.type("Amsterdam");
  const listbox = page.getByRole("listbox", { name: "From suggestions" });
  await listbox.getByRole("option").first().waitFor();
  assert.equal(await from.getAttribute("aria-expanded"), "true");
  assert.match(await page.locator("#originSuggestions + [role=status]").textContent(), /1 suggestion/);
  await page.keyboard.press("ArrowDown");
  const activeId = await from.getAttribute("aria-activedescendant");
  assert.equal(await page.locator(`#${activeId}`).getAttribute("aria-selected"), "true");
  await page.keyboard.press("Enter");
  assert.equal(await from.getAttribute("aria-expanded"), "false");
  assert.match(await from.inputValue(), /^Amsterdam/);

  await to.focus();
  await page.keyboard.type("Rotterdam");
  await page.getByRole("listbox", { name: "To suggestions" }).getByRole("option").first().waitFor();
  await page.keyboard.press("Enter");

  // The info buttons are named, and described by their tooltip.
  const fuelTip = page.getByRole("button", { name: "About car fuel" });
  const fuelTipText = await page.locator(`#${await fuelTip.getAttribute("aria-describedby")}`).textContent();
  assert.match(fuelTipText, /applies to any car leg/);
  assert.equal(
    await page.getByRole("combobox", { name: "Car fuel" }).count(),
    1,
    "the select's name is just its label",
  );

  // Submitting from the keyboard: the result is announced and the map
  // described.
  await page.getByRole("button", { name: "Calculate" }).press("Enter");
  await page.waitForSelector("#results:not([hidden])");
  assert.match(await page.locator("#resultsStatus").textContent(), /^Result: .* in total/);
  assert.equal(await page.getByRole("img", { name: /^Map of the route from Amsterdam.* to Rotterdam/ }).count(), 1);
}

function describe(violation) {
  const nodes = violation.nodes.map(
    (node) => `      ${node.target.join(" ")}\n        ${node.failureSummary.replaceAll("\n", "\n        ")}`,
  );
  return `  ✖ [${violation.impact}] ${violation.id}: ${violation.help}\n    ${violation.helpUrl}\n${nodes.join("\n")}`;
}

const server = await startStaticServer(PORT);
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
let failures = 0;
try {
  for (const [viewportName, viewport] of Object.entries(VIEWPORTS)) {
    for (const [stateName, enter] of STATES) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      const pageErrors = [];
      page.on("pageerror", (err) => pageErrors.push(String(err)));
      await mockServices(page);
      await enter(page);
      const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      const overflow = await horizontalOverflow(page);
      const label = `${stateName} (${viewportName})`;
      if (violations.length || pageErrors.length || overflow > 0) {
        failures += violations.length + pageErrors.length + (overflow > 0 ? 1 : 0);
        console.log(`✖ ${label}`);
        for (const violation of violations) console.log(describe(violation));
        for (const error of pageErrors) console.log(`  ✖ page error: ${error}`);
        if (overflow > 0) console.log(`  ✖ reflow: the page scrolls sideways by ${overflow}px`);
      } else {
        console.log(`✔ ${label}`);
      }
      await context.close();
    }
  }
  const context = await browser.newContext({ viewport: VIEWPORTS.desktop });
  const page = await context.newPage();
  await mockServices(page);
  try {
    await checkKeyboardAndScreenReaderFlow(page);
    console.log("✔ keyboard and screen reader walk-through");
  } catch (err) {
    failures++;
    console.log(`✖ keyboard and screen reader walk-through\n  ${err.message.replaceAll("\n", "\n  ")}`);
  }
  await context.close();
} finally {
  await browser.close();
  server.close();
}

if (failures) {
  console.error(`\n${failures} accessibility problem(s) found.`);
  process.exitCode = 1;
} else {
  console.log("\nNo accessibility violations found.");
}
