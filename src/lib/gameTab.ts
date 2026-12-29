/** Which part of the Game panel is open, so that others can lead there. */
import { atom } from "nanostores";

import { panel, panelSize } from "./appearance";

export type GameTab = "game" | "players" | "setup";

export const gameTab = atom<GameTab>("game");

/** Ids of the sections of the set-up which others lead to. */
export const SETUP_SECTIONS = {
    stations: "setup-stations",
    rules: "house-rules",
} as const;

/** Opens the set-up of the game, at one of its sections. */
export const openGameSetup = (section?: keyof typeof SETUP_SECTIONS) => {
    gameTab.set("setup");
    panelSize.set("full");
    panel.set("share");
    if (!section) return;
    // Once the panel is shown
    setTimeout(
        () =>
            document
                .getElementById(SETUP_SECTIONS[section])
                ?.scrollIntoView({ block: "start" }),
        50,
    );
};
