// ---- Pixel-art world map (embedded in the results) -------------------------
// A real equirectangular earth texture is downsampled onto a tiny offscreen
// canvas, then scaled back up with image-rendering:pixelated so every
// sample becomes one big square "pixel" — real geography, retro game-map
// look. Lives inside the results section itself (#mapEmbed, between the
// trip summary and the itinerary list), not as a page-wide backdrop.
// script.js still only decides WHAT to plot (points/arcs); this module
// decides HOW to draw it, as an approximate, blocky route line rather than
// a precise curve.

const MAP_PIXEL_COLS = 180; // one sample per 2° of longitude
const MAP_PIXEL_ROWS = 90; // one sample per 2° of latitude
// The "blue marble" texture, not the night/dark variant — natural colors
// (blue ocean, green/brown land) rather than a mostly-black map.
const EARTH_TEXTURE_URL = "https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg";

const mapEmbed = document.getElementById("mapEmbed");
const mapCanvas = document.getElementById("pixelMap");
const mapCtx = mapCanvas.getContext("2d");
const routeCanvas = document.getElementById("pixelRoute");
const routeCtx = routeCanvas.getContext("2d");

let sampleCanvas = null; // low-res offscreen canvas holding the downsampled map
let currentDrawRect = null; // where that sample lands on the full-size canvas
let lastPlot = null; // last plotted { points, arcs }, so a resize can redraw it

// Sized to the embed box itself (its width, driven by the card, with height
// following from its 2:1 aspect-ratio in CSS) — not the whole window.
function resizeCanvases() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = mapEmbed.clientWidth;
  const height = mapEmbed.clientHeight;
  for (const canvas of [mapCanvas, routeCanvas]) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
  }
  drawMap();
  if (lastPlot) drawRoute(lastPlot);
}

// Fills the canvas the way CSS background-size:contain would — the whole
// world always fits inside the box (never cropped). In practice the box's
// own 2:1 aspect-ratio (set in CSS) already matches the map's, so this
// fills it exactly with no letterboxing.
function drawMap() {
  mapCtx.imageSmoothingEnabled = false;
  mapCtx.fillStyle = "#06101d";
  mapCtx.fillRect(0, 0, mapCanvas.width, mapCanvas.height);
  if (!sampleCanvas) return;

  const scale = Math.min(mapCanvas.width / sampleCanvas.width, mapCanvas.height / sampleCanvas.height);
  const drawW = sampleCanvas.width * scale;
  const drawH = sampleCanvas.height * scale;
  const dx = (mapCanvas.width - drawW) / 2;
  const dy = (mapCanvas.height - drawH) / 2;
  mapCtx.drawImage(sampleCanvas, dx, dy, drawW, drawH);
  currentDrawRect = { dx, dy, drawW, drawH };
}

function loadEarthTexture() {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    sampleCanvas = document.createElement("canvas");
    sampleCanvas.width = MAP_PIXEL_COLS;
    sampleCanvas.height = MAP_PIXEL_ROWS;
    const sctx = sampleCanvas.getContext("2d");
    sctx.imageSmoothingEnabled = true; // smooth averaging while downsampling
    sctx.drawImage(img, 0, 0, MAP_PIXEL_COLS, MAP_PIXEL_ROWS);
    drawMap();
    if (lastPlot) drawRoute(lastPlot);
  };
  img.onerror = () => {
    // Texture didn't load (offline, blocked) — the plain dark fallback fill
    // from drawMap() stays up; the app is still fully usable without it.
  };
  img.src = EARTH_TEXTURE_URL;
}

// Equirectangular projection of a lat/lng onto the map's current draw rect.
function project(lat, lng) {
  if (!currentDrawRect) return null;
  const { dx, dy, drawW, drawH } = currentDrawRect;
  return {
    x: dx + ((lng + 180) / 360) * drawW,
    y: dy + ((90 - lat) / 180) * drawH,
  };
}

function drawRoute({ points, arcs }) {
  routeCtx.clearRect(0, 0, routeCanvas.width, routeCanvas.height);
  if (!points.length) return;

  const dpr = routeCanvas.width / mapEmbed.clientWidth;
  const pixelSize = Math.max(3, Math.round(3 * dpr));

  function drawPixel(x, y, color) {
    const px = Math.round(x / pixelSize) * pixelSize;
    const py = Math.round(y / pixelSize) * pixelSize;
    routeCtx.fillStyle = color;
    routeCtx.fillRect(px - pixelSize / 2, py - pixelSize / 2, pixelSize, pixelSize);
  }

  // A dotted, blocky trail between each arc's two endpoints — deliberately
  // approximate (a straight line in map space), matching the chunky map
  // style rather than a precise great-circle curve.
  for (const arc of arcs) {
    const a = project(arc.startLat, arc.startLng);
    const b = project(arc.endLat, arc.endLng);
    if (!a || !b) continue;
    // Cross the antimeridian the short way, same as a real route would.
    let bx = b.x;
    if (Math.abs(bx - a.x) > routeCanvas.width / 2) {
      bx += bx > a.x ? -routeCanvas.width : routeCanvas.width;
    }
    const steps = Math.max(1, Math.round(Math.hypot(bx - a.x, b.y - a.y) / (pixelSize * 1.6)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      drawPixel(a.x + (bx - a.x) * t, a.y + (b.y - a.y) * t, arc.color);
    }
  }

  const markerSize = pixelSize * 2;
  routeCtx.font = `${Math.max(10, pixelSize * 3)}px "Segoe UI", sans-serif`;
  routeCtx.textAlign = "center";
  points.forEach((point, i) => {
    const p = project(point.lat, point.lng);
    if (!p) return;
    routeCtx.fillStyle = point.color;
    routeCtx.fillRect(p.x - markerSize / 2, p.y - markerSize / 2, markerSize, markerSize);
    routeCtx.strokeStyle = "rgba(2, 6, 23, 0.85)";
    routeCtx.lineWidth = Math.max(1, pixelSize * 0.3);
    routeCtx.strokeRect(p.x - markerSize / 2, p.y - markerSize / 2, markerSize, markerSize);

    if (point.label) {
      // Points close together on a whole-world view (e.g. two places in the
      // same country) would otherwise draw overlapping, illegible text —
      // alternating above/below spreads them out a bit.
      const above = i % 2 === 0;
      const y = above ? p.y - markerSize / 2 - 6 : p.y + markerSize / 2 + 14;
      routeCtx.textBaseline = above ? "alphabetic" : "top";
      routeCtx.lineWidth = 3;
      routeCtx.strokeStyle = "rgba(2, 6, 23, 0.9)";
      routeCtx.strokeText(point.label, p.x, y);
      routeCtx.fillStyle = "#f1f5f9";
      routeCtx.fillText(point.label, p.x, y);
    }
  });
}

function plotItinerary(data) {
  lastPlot = data;
  drawRoute(data);
}

// A ResizeObserver on the box itself (rather than a window "resize"
// listener) catches every case that changes its size — including the
// results section going from hidden to shown, which doesn't fire a window
// resize at all but does change this box from 0×0 to its real size.
new ResizeObserver(resizeCanvases).observe(mapEmbed);
loadEarthTexture();
resizeCanvases();

window.plotItinerary = plotItinerary;
