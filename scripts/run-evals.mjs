// Build-step eval runner: serves this static site locally, drives
// evals.html in a real headless browser (via Playwright), and fails the
// process if any scenario fails. Used by .github/workflows/deploy.yml to
// gate merges and the GitHub Pages deploy on the same evals the app ships with —
// no separate test framework, just the page a human would open by hand.
//
// Retries once on failure: the evals hit live public services (Photon,
// OSRM, OurAirports) that occasionally rate-limit a burst of requests —
// a transient 429 shouldn't block a deploy the way a real regression
// should. A genuine bug fails both the first run and the retry.
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";
import { startStaticServer } from "./static-server.mjs";

const ROOT = process.cwd();
const PORT = 8795;
const EVAL_TIMEOUT_MS = 180000; // live geocoding/routing calls, not instant
const RETRY_DELAY_MS = 20000;

// Runs the full eval suite once in a fresh page and returns the failing
// items (empty array = clean pass).
async function runOnce(browser) {
  const page = await browser.newPage();
  page.on("pageerror", (err) => console.error(`[browser error] ${err}`));
  try {
    await page.goto(`http://localhost:${PORT}/evals.html`);
    await page.click("#runEvalsBtn");

    await page.waitForFunction(
      () => {
        const summary = globalThis.document.getElementById("evalSummary"); // runs in the page
        return Boolean(summary && summary.textContent.includes("passed"));
      },
      { timeout: EVAL_TIMEOUT_MS },
    );

    const summaryText = await page.textContent("#evalSummary");
    console.log(`\n${summaryText}`);

    return await page.$$eval(".eval-fail", (items) => items.map((item) => item.textContent.trim()));
  } finally {
    await page.close();
  }
}

const server = await startStaticServer(PORT);
console.log(`Serving ${ROOT} on http://localhost:${PORT}`);

// PLAYWRIGHT_CHROMIUM_PATH lets a machine with its own Chromium build use it
// instead of the one `npx playwright install` downloads (CI doesn't set it).
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });

try {
  let failedItems = await runOnce(browser);

  if (failedItems.length > 0) {
    console.log(
      `\n${failedItems.length} eval(s) failed on the first run — retrying once after ${RETRY_DELAY_MS / 1000}s`,
    );
    console.log("in case it's a transient rate limit from the live services the evals call, not a real regression.\n");
    await sleep(RETRY_DELAY_MS);
    failedItems = await runOnce(browser);
  }

  if (failedItems.length > 0) {
    console.error("\nFailing evals (after retry):\n");
    for (const text of failedItems) console.error(`${text}\n`);
    process.exitCode = 1;
  } else {
    console.log("\nAll evals passed.");
  }
} finally {
  await browser.close();
  server.close();
}
