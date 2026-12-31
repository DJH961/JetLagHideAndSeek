// @ts-check
import { createReadStream } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import react from "@astrojs/react";
import tailwind from "@astrojs/tailwind";
import AstroPWA from "@vite-pwa/astro";
import { defineConfig } from "astro/config";

const require = createRequire(import.meta.url);
/** What `src/maps/geo-utils/operators.ts` loads, and the terms it comes under. */
const ARCGIS_FILES = {
    "arcgis/esri/geometry/support/pe-wasm.wasm": require.resolve(
        "@arcgis/core/assets/esri/geometry/support/pe-wasm.wasm",
    ),
    "arcgis/copyright.txt": require.resolve("@arcgis/core/copyright.txt"),
};

/**
 * Serves the distances and circles of ArcGIS from here, always in the version
 * of the package, as its own server is out of reach offline.
 * @returns {import("astro").AstroIntegration}
 */
const arcgisFiles = () => ({
    name: "arcgis-files",
    hooks: {
        "astro:server:setup": ({ server }) => {
            server.middlewares.use((request, response, next) => {
                const path = request.url?.split("?")[0] ?? "";
                const found = Object.entries(ARCGIS_FILES).find(([name]) =>
                    path.endsWith(`/${name}`),
                );
                if (!found) return next();
                response.setHeader(
                    "Content-Type",
                    path.endsWith(".wasm") ? "application/wasm" : "text/plain",
                );
                createReadStream(found[1]).pipe(response);
            });
        },
        "astro:build:done": async ({ dir }) => {
            for (const [name, from] of Object.entries(ARCGIS_FILES)) {
                const to = fileURLToPath(new URL(name, dir));
                await mkdir(dirname(to), { recursive: true });
                await copyFile(from, to);
            }
        },
    },
});

// https://astro.build/config
export default defineConfig({
    integrations: [
        react(),
        tailwind({
            applyBaseStyles: false,
        }),
        // Before the next one, which lists the files to keep
        arcgisFiles(),
        AstroPWA({
            // Otherwise a new version waits until every tab is closed
            registerType: "autoUpdate",
            // Push and taps on notifications; public/push-sw.js
            workbox: {
                importScripts: ["push-sw.js"],
                globPatterns: ["**/*.{js,css,html,woff2}", "arcgis/**/*.wasm"],
                // The app is one file of over 2 MB, which must work offline too
                maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
            },
            manifest: {
                name: "Hide & Seek Game Manager",
                // Under the icon there is room for about 12 characters
                short_name: "H&S GM",
                description:
                    "Run a game of Jet Lag The Game: Hide and Seek on your phones: ask questions, watch the map rule out where the hiders can be, and keep the clock, curses and cards in one place.",
                icons: [
                    {
                        src: "icon-192.png",
                        sizes: "192x192",
                        type: "image/png",
                    },
                    {
                        src: "icon-512.png",
                        sizes: "512x512",
                        type: "image/png",
                    },
                    {
                        src: "icon-maskable-512.png",
                        sizes: "512x512",
                        type: "image/png",
                        purpose: "maskable",
                    },
                ],
                theme_color: "#17222d",
                background_color: "#0f1820",
            },
        }),
    ],
    devToolbar: {
        enabled: false,
    },
    // Shown in the settings, to tell versions apart
    vite: {
        // The heavy map work, see src/maps/heavy
        worker: { format: "es" },
        // Astro reads this from tsconfig, but not for workers
        resolve: {
            alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
        },
        define: { __BUILT_AT__: JSON.stringify(new Date().toISOString()) },
    },
    site: "https://djh961.github.io",
    base: "JetLagHideAndSeek",
});
