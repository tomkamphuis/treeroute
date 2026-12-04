import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  EARTH_TEXTURE_URL,
  MAP_BACKGROUND,
  MAP_PIXEL_COLS,
  MAP_PIXEL_ROWS,
  containRect,
  createPixelMap,
  project,
  shortestEndX,
  snapToGrid,
  trailPoints,
} from "../src/pixelmap.js";

describe("containRect", () => {
  it("fills a box with the same aspect ratio exactly", () => {
    assert.deepEqual(containRect(360, 180, 180, 90), { dx: 0, dy: 0, drawW: 360, drawH: 180 });
  });
  it("letterboxes a taller box vertically", () => {
    assert.deepEqual(containRect(200, 200, 180, 90), { dx: 0, dy: 50, drawW: 200, drawH: 100 });
  });
  it("pillarboxes a wider box horizontally", () => {
    assert.deepEqual(containRect(400, 100, 180, 90), { dx: 100, dy: 0, drawW: 200, drawH: 100 });
  });
});

describe("project", () => {
  const rect = { dx: 10, dy: 20, drawW: 360, drawH: 180 };
  it("maps lat/lng onto the rect (equirectangular)", () => {
    assert.deepEqual(project(0, 0, rect), { x: 190, y: 110 });
    assert.deepEqual(project(90, -180, rect), { x: 10, y: 20 });
    assert.deepEqual(project(-90, 180, rect), { x: 370, y: 200 });
  });
});

describe("snapToGrid", () => {
  it("snaps to the nearest multiple of the pixel size", () => {
    assert.equal(snapToGrid(7, 3), 6);
    assert.equal(snapToGrid(8, 3), 9);
    assert.equal(snapToGrid(0, 3), 0);
  });
});

describe("shortestEndX", () => {
  it("keeps the end when the direct way is shortest", () => {
    assert.equal(shortestEndX(100, 300, 1000), 300);
  });
  it("wraps east-to-west across the antimeridian", () => {
    assert.equal(shortestEndX(950, 50, 1000), 1050);
  });
  it("wraps west-to-east across the antimeridian", () => {
    assert.equal(shortestEndX(50, 950, 1000), -50);
  });
});

describe("trailPoints", () => {
  it("includes both ends, evenly spaced", () => {
    assert.deepEqual(trailPoints({ x: 0, y: 0 }, { x: 10, y: 0 }, 5), [
      { x: 0, y: 0 },
      { x: 5, y: 0 },
      { x: 10, y: 0 },
    ]);
  });
  it("returns the two ends for a very short line", () => {
    assert.equal(trailPoints({ x: 0, y: 0 }, { x: 0, y: 0 }, 5).length, 2);
  });
});

// ---- createPixelMap, with recording fake canvases -------------------------

function fakeContext() {
  const calls = [];
  const ctx = new Proxy(
    { calls },
    {
      get(target, prop) {
        if (prop in target) return target[prop];
        return (...args) => calls.push([prop, ...args]);
      },
      set(target, prop, value) {
        target[prop] = value;
        calls.push([`set:${String(prop)}`, value]);
        return true;
      },
    },
  );
  return ctx;
}

function fakeCanvas(doc) {
  const ctx = fakeContext();
  return { width: 0, height: 0, style: {}, ownerDocument: doc, getContext: () => ctx, ctx };
}

function setup({ clientWidth = 360, clientHeight = 180, devicePixelRatio = 1 } = {}) {
  const created = [];
  const doc = {
    createElement: () => {
      const canvas = fakeCanvas(doc);
      created.push(canvas);
      return canvas;
    },
  };
  const images = [];
  class FakeImage {
    constructor() {
      images.push(this);
    }
  }
  const embed = { clientWidth, clientHeight };
  const mapCanvas = fakeCanvas(doc);
  const routeCanvas = fakeCanvas(doc);
  const map = createPixelMap({ embed, mapCanvas, routeCanvas, win: { devicePixelRatio, Image: FakeImage } });
  return { map, embed, mapCanvas, routeCanvas, created, images };
}

const ROUTE = {
  points: [
    { lat: 52.37, lng: 4.89, color: "#0ff", label: "Amsterdam" },
    { lat: 13.75, lng: 100.5, color: "#f0f", label: "Bangkok" },
    { lat: 0, lng: 0, color: "#fff" },
  ],
  arcs: [{ startLat: 52.37, startLng: 4.89, endLat: 13.75, endLng: 100.5, color: "#fb0" }],
};

const count = (ctx, name) => ctx.calls.filter(([n]) => n === name).length;

describe("createPixelMap", () => {
  it("throws without its canvases", () => {
    assert.throws(() => createPixelMap({ embed: {}, mapCanvas: null, routeCanvas: {} }), TypeError);
  });

  it("resize() sizes both canvases to the embed box and the pixel ratio", () => {
    const { map, mapCanvas, routeCanvas } = setup({ devicePixelRatio: 1.5 });
    map.resize();
    for (const canvas of [mapCanvas, routeCanvas]) {
      assert.equal(canvas.width, 540);
      assert.equal(canvas.height, 270);
      assert.deepEqual(canvas.style, { width: "360px", height: "180px" });
    }
  });

  it("caps the pixel ratio at 2 and defaults it to 1", () => {
    const hiDpi = setup({ devicePixelRatio: 3 });
    hiDpi.map.resize();
    assert.equal(hiDpi.mapCanvas.width, 720);
    const noDpi = setup({ devicePixelRatio: undefined });
    noDpi.map.resize();
    assert.equal(noDpi.mapCanvas.width, 360);
  });

  it("drawMap() paints the dark background until a texture is set", () => {
    const { map, mapCanvas } = setup();
    map.resize();
    assert.ok(mapCanvas.ctx.calls.some(([n, v]) => n === "set:fillStyle" && v === MAP_BACKGROUND));
    assert.equal(count(mapCanvas.ctx, "fillRect"), 1);
    assert.equal(count(mapCanvas.ctx, "drawImage"), 0);
  });

  it("loadTexture() requests the earth image served with the site", () => {
    const { map, images } = setup();
    const image = map.loadTexture();
    assert.equal(images[0], image);
    assert.equal(image.src, EARTH_TEXTURE_URL);
    assert.match(EARTH_TEXTURE_URL, /\/assets\/earth-180x90\.png$/);
  });

  it("downsamples the texture once loaded and draws it scaled up", () => {
    const { map, mapCanvas, created } = setup();
    map.resize();
    const image = map.loadTexture("https://example.test/earth.jpg");
    image.onload();
    assert.equal(created.length, 1);
    assert.equal(created[0].width, MAP_PIXEL_COLS);
    assert.equal(created[0].height, MAP_PIXEL_ROWS);
    assert.deepEqual(
      created[0].ctx.calls.find(([n]) => n === "drawImage"),
      ["drawImage", image, 0, 0, MAP_PIXEL_COLS, MAP_PIXEL_ROWS],
    );
    assert.deepEqual(
      mapCanvas.ctx.calls.find(([n]) => n === "drawImage"),
      ["drawImage", created[0], 0, 0, 360, 180],
    );
  });

  it("plotItinerary() draws the trail, a marker per point and the labels", () => {
    const { map, routeCanvas } = setup();
    map.resize();
    map.setTexture({});
    map.plotItinerary(ROUTE);
    const ctx = routeCanvas.ctx;
    assert.equal(count(ctx, "clearRect"), 1);
    assert.equal(count(ctx, "strokeRect"), 3, "one marker outline per point");
    assert.equal(count(ctx, "fillText"), 2, "the unlabelled point gets no text");
    assert.ok(count(ctx, "fillRect") > 3 + 10, "trail pixels plus markers");
    assert.ok(
      ctx.calls.some(([n, v]) => n === "set:fillStyle" && v === "#fb0"),
      "trail in the arc colour",
    );
    assert.deepEqual(
      ctx.calls.filter(([n]) => n === "set:textBaseline").map(([, v]) => v),
      ["alphabetic", "top"],
      "labels alternate above/below",
    );
  });

  it("only clears the route layer before the map has been drawn", () => {
    const { map, routeCanvas } = setup();
    map.plotItinerary(ROUTE);
    assert.deepEqual(
      routeCanvas.ctx.calls.map(([n]) => n),
      ["clearRect"],
    );
  });

  it("clears the route layer for an empty plot", () => {
    const { map, routeCanvas } = setup();
    map.resize();
    map.setTexture({});
    map.plotItinerary({ points: [], arcs: [] });
    assert.equal(count(routeCanvas.ctx, "fillRect"), 0);
  });

  it("doesn't draw while the embed box has no size (results still hidden)", () => {
    const { map, routeCanvas, embed } = setup();
    map.resize();
    map.setTexture({});
    embed.clientWidth = 0;
    map.drawRoute(ROUTE);
    assert.equal(count(routeCanvas.ctx, "fillRect"), 0);
  });

  it("draws a trans-Pacific route across the date line, not across the whole map", () => {
    const { map, routeCanvas } = setup();
    map.resize();
    map.setTexture({});
    // Tokyo → Los Angeles: x≈320 → x≈62 on a 360-wide map; the short way is east, off the right edge.
    map.plotItinerary({
      points: [{ lat: 0, lng: 0, color: "#fff" }],
      arcs: [{ startLat: 35.68, startLng: 139.69, endLat: 34.05, endLng: -118.24, color: "#fb0" }],
    });
    const trailXs = [];
    let color = null;
    for (const [name, ...args] of routeCanvas.ctx.calls) {
      if (name === "set:fillStyle") color = args[0];
      if (name === "fillRect" && color === "#fb0") trailXs.push(args[0]);
    }
    assert.ok(trailXs.length > 0);
    assert.ok(
      trailXs.some((x) => x > 360),
      "continues past the right edge",
    );
    assert.ok(!trailXs.some((x) => x > 100 && x < 300), "doesn't cut back across Africa/Europe");
  });

  it("redraws the last plotted route after a resize", () => {
    const { map, routeCanvas } = setup();
    map.resize();
    map.setTexture({});
    map.plotItinerary(ROUTE);
    const before = count(routeCanvas.ctx, "strokeRect");
    map.resize();
    assert.equal(count(routeCanvas.ctx, "strokeRect"), before * 2);
  });
});
