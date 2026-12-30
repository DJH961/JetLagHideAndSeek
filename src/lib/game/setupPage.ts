/**
 * The set-up is a page of the Game tab. This ties it to `setupScreen`: opened
 * for all once somebody chose who hides, and left with a way back.
 */
import { panel } from "@/lib/appearance";
import { openPage, panelPages, resetPages } from "@/lib/panelPages";
import { room } from "@/lib/share/roomSession";

import { see, setupKey, setupNow, setupScreen } from "./flow";
import { gameClock, roundPlan } from "./ledger";

const isShown = () =>
    panel.get() === "share" && !!panelPages.get().share?.includes("setup");

/** This set-up needs no opening by itself any more. */
export const seeSetup = () =>
    see({ setup: setupKey(setupNow.get(), roundPlan.get()?.hiders ?? []) });

/** Leaves the page to change something on the map; a button leads back. */
export const setupOnMap = () => {
    if (setupScreen.get() === "open") setupScreen.set("closed");
    panel.set("map");
};

/** Returns how to stop. */
export const startSetupPage = () => {
    let shown = isShown();
    const moved = () => {
        const now = isShown();
        if (now === shown) return;
        shown = now;
        if (now) {
            if (room.get() && !gameClock.get()) setupScreen.set("open");
        } else if (setupScreen.get() === "open") {
            seeSetup();
            setupScreen.set("off");
        }
    };
    const stops = [
        panel.listen(moved),
        panelPages.listen(moved),
        setupScreen.subscribe((state) => {
            if (state === "open" && !isShown()) {
                // Back leads to the game, not to the page it was opened from
                resetPages("share");
                openPage("share", "setup", "full");
            }
        }),
        // It is no set-up any more once the round runs
        gameClock.listen((clock) => {
            if (!clock || setupScreen.get() === "off") return;
            setupScreen.set("off");
            resetPages("share");
        }),
    ];
    return () => stops.forEach((stop) => stop());
};
