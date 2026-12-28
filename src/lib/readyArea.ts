/** The stations which come and go with the ready-made game area. */
import { persistentAtom } from "@nanostores/persistent";

import { readStations, type StationSettings } from "@/lib/share/mapState";
import { isLakeConstance, lakeConstanceStations } from "@/maps/lakeConstance";

type Listed = ReturnType<typeof lakeConstanceStations>;

/** What to return to: the user's own set-up, and their edits to the list. */
export const readyAreaStations = persistentAtom<{
    before?: Listed;
    edited?: Listed;
}>("readyAreaStations", {}, { encode: JSON.stringify, decode: JSON.parse });

const NONE: Listed = {
    useCustomStations: false,
    includeDefaultStations: false,
    customStations: [],
    disabledStations: [],
};

const listed = (x: StationSettings): Listed => ({
    useCustomStations: x.useCustomStations,
    includeDefaultStations: x.includeDefaultStations,
    customStations: x.customStations,
    disabledStations: x.disabledStations,
});

/**
 * The station settings for a new game area, or null when they stay. Keeps the
 * present ones for the way back.
 */
export const stationsForArea = (
    from: Parameters<typeof isLakeConstance>[0],
    to: Parameters<typeof isLakeConstance>[0],
): StationSettings | null => {
    const enters = isLakeConstance(to);
    if (isLakeConstance(from) === enters) return null;
    const now = readStations();
    const kept = readyAreaStations.get();
    readyAreaStations.set({
        ...kept,
        [enters ? "before" : "edited"]: listed(now),
    });
    return {
        ...now,
        ...(enters
            ? (kept.edited ?? lakeConstanceStations())
            : (kept.before ?? NONE)),
    };
};
