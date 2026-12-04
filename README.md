# Treeroute

See the carbon cost of every route. A static site (plain HTML/CSS and native
ES modules, no build step) served from GitHub Pages.

## Code layout

| Path                                                 | What it does                                                                           |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `src/emissions.js`                                   | Emission factors and the per-leg calculations (car, train, ferry, bus, flight)         |
| `src/trip.js`                                        | The whole calculation for one trip (`calculateTrip`), shared by the app and the evals  |
| `src/comparison.js`, `src/warnings.js`               | Greener alternatives, short-trip options and feasibility warnings                      |
| `src/trees.js`                                       | Tree-years / years-to-absorb figures                                                   |
| `src/routing.js`, `src/places.js`, `src/airports.js` | OSRM routing, Photon place search and the nearest-airport lookup                       |
| `data/airports.json`, `src/airports-dataset.js`      | Scheduled-service airports, rebuilt weekly from OurAirports (`npm run build:airports`) |
| `src/http.js`                                        | `fetch` with a timeout, used by all three services                                     |
| `src/presenters.js`, `src/format.js`                 | Text shown on the results card                                                         |
| `src/app.js`, `src/place-search.js`                  | Page wiring and the autocomplete box                                                   |
| `src/pixelmap.js`, `src/globe.js`                    | The pixel-art map and what gets plotted on it                                          |
| `src/main.js`                                        | Entry point loaded by `index.html`                                                     |
| `src/types.js`                                       | Shared JSDoc types (trip, leg, place…), checked by `npm run typecheck`                 |

## Checks

```sh
npm ci
npm run lint        # ESLint (bug-catching rules, no unsafe innerHTML) + Prettier formatting
npm run typecheck   # TypeScript checks the JSDoc types in the plain .js files (no build step)
npm test            # unit tests for every function in src/, with a coverage gate (offline, ~2 s)
npm run test:evals  # end-to-end scenarios against the live services in a headless browser
npm run test:a11y   # axe-core accessibility audit + keyboard/screen-reader walk-through (services mocked)
npm run test:lighthouse  # Lighthouse scores and budgets from lighthouserc.json (set CHROME_PATH if Chrome isn't installed)
npm run check       # lint + typecheck + unit tests in one go
npm run format      # fix formatting and auto-fixable lint findings
```

All of them run on every pull request and must pass before merging to
`main`; every push to `main` runs them again and then deploys.

## Dependencies and security

- The site loads nothing from CDNs: the map texture (`assets/earth-180x90.png`,
  NASA Blue Marble, public domain, pre-shrunk to the 180×90 grid the map
  uses) and the airport list are served with the site. The only outside
  calls are place search (Photon) and routing (OSRM), and a
  Content-Security-Policy in the page allows exactly those.
- GitHub Actions are pinned to full commit SHAs; Dependabot opens weekly
  update PRs for them and for the npm dev tooling.

To serve the app locally, run any static server from the repo root (ES
modules don't load from `file://`), e.g. `python3 -m http.server`, and open
http://localhost:8000.
