/**
 * Small train stops, "halts" on the map, count in new games. Games from before
 * keep their stations until they get another area.
 */
export const TRAIN_STATIONS = ["[railway=station]"];
export const WITH_SMALL_STOPS = ["[railway=station]", "[railway=halt]"];

const OPTIONS = "displayHidingZonesOptions";
const FROM_BEFORE = "trainStopsFromBefore";

/** Any of these tells that somebody has played or set up a game here. */
const USED = [
    "mapGeoLocation",
    "additionalMapGeoLocations",
    "polyGeoJSON",
    "questions",
    "room",
    "gameRecords",
];

/**
 * Writes down which stations count where nobody has chosen yet, as only that
 * tells games from before from new ones. Before anything reads them.
 */
export const settleTrainStops = (
    storage: Pick<Storage, "getItem" | "setItem">,
) => {
    if (storage.getItem(OPTIONS) !== null) return;
    const used = USED.some((key) => storage.getItem(key) !== null);
    if (used) storage.setItem(FROM_BEFORE, "true");
    storage.setItem(
        OPTIONS,
        JSON.stringify(used ? TRAIN_STATIONS : WITH_SMALL_STOPS),
    );
};

try {
    if (typeof localStorage !== "undefined") settleTrainStops(localStorage);
} catch {
    // Storage is off: this visit is a new game anyway
}
