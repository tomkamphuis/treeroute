# Treeroute

See the carbon cost of every route. A static site (plain HTML/CSS and native
ES modules, no build step) served from GitHub Pages.

## Code layout

| Path | What it does |
| --- | --- |
| `src/emissions.js` | Emission factors and the per-leg calculations (car, train, ferry, bus, flight) |
| `src/trip.js` | The whole calculation for one trip (`calculateTrip`), shared by the app and the evals |
| `src/comparison.js`, `src/warnings.js` | Greener alternatives, short-trip options and feasibility warnings |
| `src/trees.js` | Tree-years / years-to-absorb figures |
| `src/routing.js`, `src/places.js`, `src/airports.js` | OSRM routing, Photon place search and the OurAirports dataset |
| `src/http.js` | `fetch` with a timeout, used by all three services |
| `src/presenters.js`, `src/format.js` | Text shown on the results card |
| `src/app.js`, `src/place-search.js` | Page wiring and the autocomplete box |
| `src/pixelmap.js`, `src/globe.js` | The pixel-art map and what gets plotted on it |
| `src/main.js` | Entry point loaded by `index.html` |

## Tests

```sh
npm ci
npm test            # unit tests for every function in src/, with a coverage gate (offline, ~2 s)
npm run test:evals  # end-to-end scenarios against the live services in a headless browser
```

Both run on every pull request and must pass before merging to `main`; every
push to `main` runs them again and then deploys.

To serve the app locally, run any static server from the repo root (ES
modules don't load from `file://`), e.g. `python3 -m http.server`, and open
http://localhost:8000.
