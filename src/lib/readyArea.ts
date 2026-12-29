/** The stations which come and go with a ready-made game area. */
import { persistentAtom } from "@nanostores/persistent";

import { type AreaPack, readyPackOf, readyStations } from "@/lib/areas";
import { readStations, type StationSettings } from "@/lib/share/mapState";

type Listed = Pick<
    StationSettings,
    | "useCustomStations"
    | "includeDefaultStations"
    | "customStations"
    | "disabledStations"
>;

/**
 * What to return to: the user's own set-up, and their edits to each area's
 * list. `edited` is from before there were several areas.
 */
export const readyAreaStations = persistentAtom<{
    before?: Listed;
    edited?: Listed;
    edits?: Record<string, Listed>;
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

const editsOf = (
    pack: AreaPack,
    { edited, edits }: ReturnType<typeof readyAreaStations.get>,
) => edits?.[pack.id] ?? (pack.ready!.legacyStationEdits ? edited : undefined);

type Area = Parameters<typeof readyPackOf>[0];

/**
 * The station settings for a new game area, or null when they stay. Keeps the
 * present ones for the way back.
 */
export const stationsForArea = (
    from: Area,
    to: Area,
): StationSettings | null => {
    const left = readyPackOf(from);
    const entered = readyPackOf(to);
    if (left === entered) return null;
    const now = readStations();
    const stored = readyAreaStations.get();
    const kept = left
        ? { ...stored, edits: { ...stored.edits, [left.id]: listed(now) } }
        : { ...stored, before: listed(now) };
    readyAreaStations.set(kept);
    return {
        ...now,
        ...(entered
            ? (editsOf(entered, kept) ?? readyStations(entered))
            : (kept.before ?? NONE)),
    };
};
