import { useStore } from "@nanostores/react";
import { useLayoutEffect } from "react";

import { isDark, theme } from "@/lib/appearance";

/** The card colours of globals.css, for the browser's own bars. */
const BAR_COLOURS = { light: "#ffffff", dark: "#17222d" };

/** Keeps `dark` on <html>, `isDark` and the browser colour in step. */
export const ThemeController = () => {
    const $theme = useStore(theme);

    useLayoutEffect(() => {
        const system = window.matchMedia("(prefers-color-scheme: dark)");
        const apply = () => {
            const dark =
                $theme === "dark" || ($theme === "system" && system.matches);
            document.documentElement.classList.toggle("dark", dark);
            document
                .querySelector('meta[name="theme-color"]')
                ?.setAttribute("content", BAR_COLOURS[dark ? "dark" : "light"]);
            isDark.set(dark);
        };
        apply();
        system.addEventListener("change", apply);
        return () => system.removeEventListener("change", apply);
    }, [$theme]);

    return null;
};
