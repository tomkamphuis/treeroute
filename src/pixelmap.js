// ---- Pixel-art world map (embedded in the results) -------------------------
// A real equirectangular earth texture is downsampled onto a tiny offscreen
// canvas, then scaled back up with image-rendering:pixelated so every
// sample becomes one big square "pixel" — real geography, retro game-map
// look. globe.js decides WHAT to plot (points/arcs); this module decides
// HOW to draw it, as an approximate, blocky route line rather than a
// precise curve.

export const MAP_PIXEL_COLS = 180; // one sample per 2° of longitude
export const MAP_PIXEL_ROWS = 90; // one sample per 2° of latitude
// NASA's "Blue Marble" (public domain): natural colors (blue ocean,
// green/brown land) rather than a mostly-black night map. Served with the
// site, already downsampled to the grid size (41 KB instead of a 1.4 MB
// 4096×2048 JPEG from a CDN on every page load).
export const EARTH_TEXTURE_URL = new URL("../assets/earth-180x90.png", import.meta.url).href;
export const MAP_BACKGROUND = "#06101d";
const MAX_DEVICE_PIXEL_RATIO = 2;

/** @typedef {import("./types.js").GlobeData} GlobeData */
/** @typedef {{ dx: number, dy: number, drawW: number, drawH: number }} Rect */
/** @typedef {{ x: number, y: number }} XY */

// Where a sample image lands when scaled to fit inside a canvas the way CSS
// background-size:contain would — never cropped, centered.
/** @returns {Rect} */
export function containRect(canvasWidth, canvasHeight, imageWidth, imageHeight) {
  const scale = Math.min(canvasWidth / imageWidth, canvasHeight / imageHeight);
  const drawW = imageWidth * scale;
  const drawH = imageHeight * scale;
  return { dx: (canvasWidth - drawW) / 2, dy: (canvasHeight - drawH) / 2, drawW, drawH };
}

// Equirectangular projection of a lat/lng onto a draw rect.
/**
 * @param {number} lat
 * @param {number} lng
 * @param {Rect} rect
 * @returns {XY}
 */
export function project(lat, lng, rect) {
  return {
    x: rect.dx + ((lng + 180) / 360) * rect.drawW,
    y: rect.dy + ((90 - lat) / 180) * rect.drawH,
  };
}

// Snaps a coordinate to the centre of its pixel-grid cell.
export function snapToGrid(value, pixelSize) {
  return Math.round(value / pixelSize) * pixelSize;
}

// The end x to draw towards so a line crosses the antimeridian the short
// way, same as a real route would.
export function shortestEndX(startX, endX, mapWidth) {
  if (Math.abs(endX - startX) <= mapWidth / 2) return endX;
  return endX > startX ? endX - mapWidth : endX + mapWidth;
}

// Evenly spaced points from a to b, roughly `spacing` apart (always
// including both ends).
export function trailPoints(a, b, spacing) {
  const steps = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / spacing));
  return Array.from({ length: steps + 1 }, (_, i) => ({
    x: a.x + ((b.x - a.x) * i) / steps,
    y: a.y + ((b.y - a.y) * i) / steps,
  }));
}

// Renders onto the given map + route canvases inside `embed`. Returns the
// functions the page needs; nothing is drawn until resize() is called.
/**
 * @param {object} elements
 * @param {HTMLElement} elements.embed
 * @param {HTMLCanvasElement} elements.mapCanvas
 * @param {HTMLCanvasElement} elements.routeCanvas
 * @param {Window & typeof globalThis} [elements.win]
 */
export function createPixelMap({ embed, mapCanvas, routeCanvas, win = globalThis.window }) {
  if (!embed || !mapCanvas || !routeCanvas)
    throw new TypeError("createPixelMap needs embed, mapCanvas and routeCanvas");
  const mapCtx = /** @type {CanvasRenderingContext2D} */ (mapCanvas.getContext("2d"));
  const routeCtx = /** @type {CanvasRenderingContext2D} */ (routeCanvas.getContext("2d"));
  /** @type {HTMLCanvasElement | null} */
  let sampleCanvas = null; // low-res offscreen canvas holding the downsampled map
  /** @type {Rect | null} */
  let drawRect = null; // where that sample lands on the full-size canvas
  /** @type {GlobeData | null} */
  let lastPlot = null; // last plotted { points, arcs }, so a resize can redraw it

  function drawMap() {
    mapCtx.imageSmoothingEnabled = false;
    mapCtx.fillStyle = MAP_BACKGROUND;
    mapCtx.fillRect(0, 0, mapCanvas.width, mapCanvas.height);
    if (!sampleCanvas) return;
    const rect = containRect(mapCanvas.width, mapCanvas.height, sampleCanvas.width, sampleCanvas.height);
    mapCtx.drawImage(sampleCanvas, rect.dx, rect.dy, rect.drawW, rect.drawH);
    drawRect = rect;
  }

  /** @param {GlobeData} data */
  function drawRoute({ points, arcs }) {
    routeCtx.clearRect(0, 0, routeCanvas.width, routeCanvas.height);
    const rect = drawRect;
    if (!points.length || !rect || !embed.clientWidth) return;

    const dpr = routeCanvas.width / embed.clientWidth;
    const pixelSize = Math.max(3, Math.round(3 * dpr));
    const drawPixel = ({ x, y }, color) => {
      routeCtx.fillStyle = color;
      routeCtx.fillRect(
        snapToGrid(x, pixelSize) - pixelSize / 2,
        snapToGrid(y, pixelSize) - pixelSize / 2,
        pixelSize,
        pixelSize,
      );
    };

    // A dotted, blocky trail between each arc's endpoints — deliberately a
    // straight line in map space, matching the chunky style.
    for (const arc of arcs) {
      const a = project(arc.startLat, arc.startLng, rect);
      const b = project(arc.endLat, arc.endLng, rect);
      const end = { x: shortestEndX(a.x, b.x, routeCanvas.width), y: b.y };
      for (const point of trailPoints(a, end, pixelSize * 1.6)) drawPixel(point, arc.color);
    }

    const markerSize = pixelSize * 2;
    routeCtx.font = `${Math.max(10, pixelSize * 3)}px "Segoe UI", sans-serif`;
    routeCtx.textAlign = "center";
    points.forEach((point, i) => {
      const p = project(point.lat, point.lng, rect);
      routeCtx.fillStyle = point.color;
      routeCtx.fillRect(p.x - markerSize / 2, p.y - markerSize / 2, markerSize, markerSize);
      routeCtx.strokeStyle = "rgba(2, 6, 23, 0.85)";
      routeCtx.lineWidth = Math.max(1, pixelSize * 0.3);
      routeCtx.strokeRect(p.x - markerSize / 2, p.y - markerSize / 2, markerSize, markerSize);
      if (!point.label) return;
      // Points close together on a whole-world view would otherwise draw
      // overlapping text — alternating above/below spreads them out a bit.
      const above = i % 2 === 0;
      const y = above ? p.y - markerSize / 2 - 6 : p.y + markerSize / 2 + 14;
      routeCtx.textBaseline = above ? "alphabetic" : "top";
      routeCtx.lineWidth = 3;
      routeCtx.strokeStyle = "rgba(2, 6, 23, 0.9)";
      routeCtx.strokeText(point.label, p.x, y);
      routeCtx.fillStyle = "#f1f5f9";
      routeCtx.fillText(point.label, p.x, y);
    });
  }

  function redraw() {
    drawMap();
    if (lastPlot) drawRoute(lastPlot);
  }

  // Sized to the embed box itself (its width driven by the card, height by
  // its 2:1 aspect-ratio in CSS) — not the whole window.
  function resize() {
    const dpr = Math.min(win?.devicePixelRatio || 1, MAX_DEVICE_PIXEL_RATIO);
    const width = embed.clientWidth;
    const height = embed.clientHeight;
    for (const canvas of [mapCanvas, routeCanvas]) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    redraw();
  }

  // Downsamples a loaded earth image into the low-res sample canvas.
  /** @param {CanvasImageSource} image */
  function setTexture(image) {
    const sample = mapCanvas.ownerDocument.createElement("canvas");
    sample.width = MAP_PIXEL_COLS;
    sample.height = MAP_PIXEL_ROWS;
    const sampleCtx = /** @type {CanvasRenderingContext2D} */ (sample.getContext("2d"));
    sampleCtx.imageSmoothingEnabled = true; // smooth averaging while downsampling
    sampleCtx.drawImage(image, 0, 0, MAP_PIXEL_COLS, MAP_PIXEL_ROWS);
    sampleCanvas = sample;
    redraw();
  }

  // If the texture can't load (offline, blocked), the plain dark fill stays
  // up; the app is fully usable without it.
  function loadTexture(url = EARTH_TEXTURE_URL) {
    const image = new win.Image();
    image.onload = () => setTexture(image);
    image.src = url;
    return image;
  }

  /** @param {GlobeData} data */
  function plotItinerary(data) {
    lastPlot = data;
    drawRoute(data);
  }

  return { resize, drawMap, drawRoute, setTexture, loadTexture, plotItinerary };
}
