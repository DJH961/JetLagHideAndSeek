/** What seekers do with a station, the same from every place. */
import { disregardedStations } from "@/lib/context";
import { stopForRest } from "@/lib/game/resting";
import { resetPages, scrollToId } from "@/lib/panelPages";
import { startSearch } from "@/lib/searchStation";

/** Where the sign of the searched zone is, to scroll to it. */
export const SEARCH_SIGN = "search-sign";

export const searchZone = (id: string) => {
    if (stopForRest()) return;
    startSearch(id);
    // The first screen has the sign of it, also for the way back
    resetPages("stations");
    scrollToId(SEARCH_SIGN);
};

export const toggleDisregard = (id: string, off: boolean) => {
    const others = disregardedStations.get().filter((x) => x !== id);
    disregardedStations.set(off ? [...others, id] : others);
};
