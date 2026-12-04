// Rebuilds data/airports.json from the live OurAirports dataset. Run by the
// weekly "Update airports" workflow (which opens a PR when it changed), or
// by hand: `npm run build:airports`.
import { writeFile } from "node:fs/promises";
import { fetchOurAirports, serializeAirports } from "../src/airports-dataset.js";

const OUTPUT = new URL("../data/airports.json", import.meta.url);

const airports = await fetchOurAirports();
await writeFile(OUTPUT, serializeAirports(airports));
console.log(`Wrote ${airports.length} airports to data/airports.json`);
