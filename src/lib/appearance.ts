import { persistentAtom } from "@nanostores/persistent";
import { atom, computed } from "nanostores";

const json = { encode: JSON.stringify, decode: JSON.parse };

/** "system" follows the phone's light or dark setting, also while running. */
export const theme = persistentAtom<"system" | "light" | "dark">(
    "theme",
    "system",
);
/** The mode in use; kept up to date together with `dark` on <html>. */
export const isDark = atom<boolean>(false);

/**
 * Colourblind-friendly colours plus patterns, letters and colour names, so
 * that nothing is told apart by colour alone. Only affects this phone:
 * questions keep their stored colour, so friends see the usual ones.
 */
export const colorblindMode = persistentAtom<boolean>(
    "colorblindMode",
    false,
    json,
);

/** What gives a question its colour on this phone; see `questionStyle`. */
export const questionColours = persistentAtom<"kind" | "own">(
    "questionColours",
    "kind",
);

/** Null until chosen: then it goes with the colourblind mode. */
export const lineColourWords = persistentAtom<boolean | null>(
    "lineColourWords",
    null,
    json,
);
/** Whether line colours are written out as words. */
export const showColourWords = computed(
    [lineColourWords, colorblindMode],
    (own, colorblind) => own ?? colorblind,
);

/** Which panel is open over the map. On wide screens it sits beside it. */
export type Panel =
    | "map"
    | "questions"
    | "stations"
    | "hider"
    | "share"
    | "settings";
export const panel = atom<Panel>("map");
/** Hiders have no tab for the stations unless they switch it on. */
export const hiderStationsTab = persistentAtom<boolean>(
    "hiderStationsTab",
    false,
    json,
);
/** How far the panel covers the map on phones. */
export const panelSize = atom<"half" | "full">("half");

/** Question to highlight in the list and on the map; set by tapping either. */
export const focusedQuestion = atom<number | null>(null);
/** Shows a question on the map (pans to its pin) or its card in the list. */
export const showQuestion = (key: number, where: "map" | "questions") => {
    focusedQuestion.set(null);
    focusedQuestion.set(key);
    panel.set(where);
};
