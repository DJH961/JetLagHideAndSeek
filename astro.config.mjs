// @ts-check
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
                name: "Jet Lag Hide and Seek Map Generator",
                short_name: "Map Generator",
                description:
                    "Automatically generate maps for Jet Lag The Game: Hide and Seek with ease! Simply name the questions and watch the map eliminate hundreds of possibilities in seconds.",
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
        define: { __BUILT_AT__: JSON.stringify(new Date().toISOString()) },
    },
    site: "https://djh961.github.io",
    base: "JetLagHideAndSeek",
});
