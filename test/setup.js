// Loaded before every test file (see the "test" script in package.json).
//
// Unit tests must never reach a real third-party service (Photon, OSRM,
// OurAirports, the map texture CDN): that would make them slow, flaky and
// dependent on someone else's uptime and rate limits. The app's service
// code deliberately swallows network errors (a failed lookup just shows
// fewer results), so a test that forgot its stub could pass by accident
// while silently hitting — or failing to hit — the real API.
//
// This replaces the real network with one that refuses every request and
// marks the whole run as failed, even if the code under test catches the
// error. Tests opt in to a fake response per test with stubFetch().
function unmockedRequest(kind, target) {
  const message = `Unmocked ${kind} to ${target} — unit tests must stub every network call (see test/helpers.js stubFetch).`;
  process.stderr.write(`\n✖ ${message}\n`);
  process.exitCode = 1;
  return new Error(message);
}

globalThis.fetch = async (url) => {
  throw unmockedRequest("fetch", String(url));
};

for (const name of ["XMLHttpRequest", "WebSocket", "EventSource"]) {
  if (name in globalThis) {
    globalThis[name] = class {
      constructor(url) {
        throw unmockedRequest(name, String(url));
      }
    };
  }
}
