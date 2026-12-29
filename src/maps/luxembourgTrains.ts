/** Which stations of Luxembourg have passenger trains, by its timetable. */
import type { StationPlace } from "@/maps/api";
import { matchStations, type ServiceData } from "@/maps/service";

export const TRAIN_FILTERS = ["[railway=station]", "[railway=halt]"];

const TRAIN = 0;

/** Ids of the stations with trains; the others are for funiculars and the like. */
export const trainStationIds = (
    stations: StationPlace[],
    data: ServiceData,
): Set<string> => {
    const hasTrains = (index: number) =>
        (data.lineSets?.[data.stops[index][7]?.[0] ?? -1] ?? []).some(
            (line) => data.lines?.[line][1] === TRAIN,
        );
    return new Set(
        [...matchStations(stations, data)]
            .filter(([, found]) => found.some(hasTrains))
            .map(([id]) => id),
    );
};
