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
    | "saved"
    | "questions"
    | "matching"
    | "measuring"
    | "radar"
    | "thermometer"
    | "tentacles"
    | "photos"
    | "weather"
    | "asking"
    | "curses"
    | "numbers"
    | "map";

/** What lies between a page and the set-up. */
const BEHIND: Partial<Record<SetupPage, SetupPage>> = {
    matching: "questions",
    measuring: "questions",
    radar: "questions",
    thermometer: "questions",
    tentacles: "questions",
    photos: "questions",
    weather: "questions",
    curses: "cards",
    numbers: "curses",
};

/** One of them, with a way back to the set-up, one step at a time. */
export const openSetupPage = (page: SetupPage) => {
    openPage("share", "setup", "full");
    const way: SetupPage[] = [page];
    for (let at = BEHIND[page]; at; at = BEHIND[at]) way.unshift(at);
    way.forEach((x) => openPage("share", `setup-${x}`));
};

/** Opens the set-up of the game, at one of its sections. */
export const openGameSetup = (section?: keyof typeof SETUP_SECTIONS) => {
    if (section === "stations") return openSetupPage("stations");
    openPage("share", "setup", "full");
    if (section) scrollToId(SETUP_SECTIONS[section]);
};

/** What the first screen shows besides the round: nothing which is empty. */
export const gameParts = ({
    inRoom,
    clock,
    hiding,
    answers,
    results,
    notes,
    questions,
    over,
}: {
    inRoom: boolean;
    /** A round is on, or over and still there. */
    clock: boolean;
    hiding: boolean;
    /** How many there are of each. */
    answers: number;
    results: number;
    notes: number;
    questions: number;
    over: boolean;
}) => ({
    ask: !inRoom && !clock,
    // Without a room only a hider can check
    check: (inRoom || hiding) && answers > 0,
    results: results > 0,
    notes: notes > 0,
    // Also without a round: it decides the stations and questions
    setup: true,
    together: !inRoom && clock,
    end: clock || over || results > 0 || questions > 0,
    leave: inRoom,
});

export type GameParts = ReturnType<typeof gameParts>;

/**
 * While somebody looks at them, checks and notes neither come nor go, so that
 * nothing moves under a finger. What needs an answer shows further up anyway.
 */
export const steadyParts = (
    shown: GameParts,
    now: GameParts,
    looking: boolean,
): GameParts => {
    const moved = (Object.keys(now) as (keyof GameParts)[]).filter(
        (part) => shown[part] !== now[part],
    );
    if (!moved.length) return shown;
    // The rest changes only along with the round or the room
    const big = moved.some((part) => !["check", "notes", "end"].includes(part));
    if (big || !looking) return now;
    return shown.end === now.end ? shown : { ...shown, end: now.end };
};
