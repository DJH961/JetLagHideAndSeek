/** Whether the cards move: the switch in Settings, and the phone's own. */
import { persistentAtom } from "@nanostores/persistent";

/** For this phone only. */
export const cardMotion = persistentAtom<boolean>("hiderCardMotion", true, {
    encode: JSON.stringify,
    decode: JSON.parse,
});

/** The phone itself asks for less motion. */
export const phoneIsCalm = () =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const isCalm = () => !cardMotion.get() || phoneIsCalm();

// For deck.css, which knows only the phone's own setting
if (typeof document !== "undefined") {
    cardMotion.subscribe((on) => {
        document.documentElement.toggleAttribute("data-cards-calm", !on);
    });
}
