/** Loads the regional curses once this game has some, and the preset. */
import { computed } from "nanostores";

import { AREA_PACKS } from "@/lib/areas";

import { loadAreaCards } from "./areaCards";
import { changeHouseRules } from "./clock";
import { curseCard } from "./curses";
import { deckNow } from "./hiderDeck";
import { curseDeck, curses, gameClock, houseRules } from "./ledger";
import { regionalPacks } from "./localCurses";
import { regionHere, switchRegion } from "./regionalGame";

/** Curses of this game by their id, wherever it is played by now. */
const inUse = computed([curses, curseDeck, deckNow], (played, numbered, deck) =>
    [
        ...played.map((c) => c.card),
        ...(numbered?.cards ?? []).map((c) => c.card),
        ...[
            ...(deck?.hand ?? []),
            ...(deck?.gone ?? []),
            ...(deck?.offer?.cards ?? []),
        ].map((c) => /^curse-(.*)#/.exec(c)?.[1]),
    ].filter((id): id is string => !!id),
);

const load = () => {
    void loadAreaCards(
        // A round goes on with what it began with, also after its area changed
        inUse.get().some((id) => !curseCard(id))
            ? AREA_PACKS
            : regionalPacks.get(),
    );
};

/**
 * A place with questions of its own is played with them, until somebody
 * switches them off. Never while a clock runs: a game keeps its questions.
 */
export const presetRegional = () => {
    const pack = regionHere.get();
    const rules = houseRules.get();
    if (!pack || rules.regional?.[pack.id]) return;
    if (gameClock.get()?.foundAt === null) return;
    changeHouseRules(switchRegion(rules, pack, true));
};

/** Until the area and the rules of a room are both there. */
const SETTLED_MS = 800;

export const startRegional = () => {
    let timer: ReturnType<typeof setTimeout>;
    const soon = () => {
        clearTimeout(timer);
        timer = setTimeout(presetRegional, SETTLED_MS);
    };
    const stops = [
        regionalPacks.subscribe(load),
        inUse.subscribe(load),
        regionHere.subscribe(soon),
        houseRules.subscribe(soon),
        gameClock.subscribe(soon),
        () => clearTimeout(timer),
    ];
    window.addEventListener("online", load);
    return () => {
        stops.forEach((stop) => stop());
        window.removeEventListener("online", load);
    };
};
