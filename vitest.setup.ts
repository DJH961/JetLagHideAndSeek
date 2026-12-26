import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import esriConfig from "@arcgis/core/config.js";

// ArcGIS' projection engine expects CommonJS globals when it runs in Node, and
// looks for its .wasm file in `__dirname`.
const globals = globalThis as any;
const require = createRequire(import.meta.url);
globals.require ??= require;
globals.__dirname ??= dirname(fileURLToPath(import.meta.url));

// Load the engine from node_modules instead of the ArcGIS CDN.
esriConfig.assetsPath = join(
    dirname(require.resolve("@arcgis/core/package.json")),
    "assets",
);
