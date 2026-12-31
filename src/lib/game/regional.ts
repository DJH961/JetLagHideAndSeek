/** Loads the regional curses once this game has some. */
import { computed } from "nanostores";

import { AREA_PACKS } from "@/lib/areas";

import { loadAreaCards } from "./areaCards";
import { curseCard } from "./curses";
import { deckNow } from "./hiderDeck";
import { curseDeck, curses } from "./ledger";
import { regionalPacks } from "./localCurses";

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

export const startRegional = () => {
    const stops = [regionalPacks.subscribe(load), inUse.subscribe(load)];
    window.addEventListener("online", load);
    return () => {
        stops.forEach((stop) => stop());
        window.removeEventListener("online", load);
    };
};
