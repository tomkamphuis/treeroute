// ---- Entry point -----------------------------------------------------------------
import { initApp } from "./app.js";
import { createPixelMap } from "./pixelmap.js";

const embed = /** @type {HTMLElement} */ (document.getElementById("mapEmbed"));
const pixelMap = createPixelMap({
  embed,
  mapCanvas: /** @type {HTMLCanvasElement} */ (document.getElementById("pixelMap")),
  routeCanvas: /** @type {HTMLCanvasElement} */ (document.getElementById("pixelRoute")),
});
// A ResizeObserver on the box itself catches every size change — including
// the results section going from hidden to shown, which fires no window
// resize but changes this box from 0×0 to its real size.
new ResizeObserver(pixelMap.resize).observe(embed);
pixelMap.loadTexture();
pixelMap.resize();

initApp(document, { plot: pixelMap.plotItinerary });
