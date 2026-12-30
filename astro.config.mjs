// @ts-check
import { fileURLToPath } from "node:url";

import react from "@astrojs/react";
import tailwind from "@astrojs/tailwind";
import AstroPWA from "@vite-pwa/astro";
import { defineConfig } from "astro/config";

// https://astro.build/config
export default defineConfig({
    integrations: [
        react(),
        tailwind({
            applyBaseStyles: false,
        }),
        AstroPWA({
            // Otherwise a new version waits until every tab is closed
            registerType: "autoUpdate",
            // Push and taps on notifications; public/push-sw.js
            workbox: {
                importScripts: ["push-sw.js"],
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
