/** Which part of the Game panel is open, so that others can lead there. */
import { computed } from "nanostores";

import { openPage, pageOf, panelPages, scrollToId } from "./panelPages";

export type GameTab = "game" | "players" | "setup";

/** Of the pages of the Game panel; all others count as "game". */
export const gameTab = computed(panelPages, (stacks): GameTab => {
    const page = pageOf("share", stacks);
    // Those behind the set-up belong to it
    return page === "players"
        ? page
        : page?.startsWith("setup")
          ? "setup"
          : "game";
});

/** Changes it without opening the panel. */
export const setGameTab = (tab: GameTab) => {
    if (gameTab.get() === tab) return;
    panelPages.set({
        ...panelPages.get(),
        share: tab === "game" ? [] : [tab],
    });
};

/** Ids of the sections of the set-up which others lead to. */
export const SETUP_SECTIONS = {
    stations: "setup-stations",
    rules: "house-rules",
} as const;

/** The pages behind the set-up. */
export type SetupPage =
    | "area"
    | "size"
    | "stations"
    | "time"
    | "team"
    | "cards"
    | "all"
    | "answers"
    | "veto"
    | "photos"
    | "sizes"
    | "curses"
    | "rests"
    | "undo"
    | "saved"
    | "extras"
    | "expert"
    | "local";

/** One of them, with a way back to the set-up. */
export const openSetupPage = (page: SetupPage) => {
    openPage("share", "setup", "full");
    openPage("share", `setup-${page}`);
};

/** Opens the set-up of the game, at one of its sections. */
export const openGameSetup = (section?: keyof typeof SETUP_SECTIONS) => {
    if (section === "stations") return openSetupPage("stations");
    openPage("share", "setup", "full");
    if (section) scrollToId(SETUP_SECTIONS[section]);
};
