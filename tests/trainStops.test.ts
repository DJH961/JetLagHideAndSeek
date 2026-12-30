import { expect, it } from "vitest";

import {
    settleTrainStops,
    TRAIN_STATIONS,
    WITH_SMALL_STOPS,
} from "@/lib/trainStops";

const phone = (stored: Record<string, string>) => {
    settleTrainStops({
        getItem: (key) => stored[key] ?? null,
        setItem: (key, value) => void (stored[key] = value),
    });
    return stored;
};
const kinds = (stored: Record<string, string>) =>
    JSON.parse(stored.displayHidingZonesOptions);

it("counts small train stops on a new phone, also after its first area", () => {
    const stored = phone({ theme: "dark" });
    expect(kinds(stored)).toEqual(WITH_SMALL_STOPS);
    stored.mapGeoLocation = "{}";
    expect(kinds(phone(stored))).toEqual(WITH_SMALL_STOPS);
    expect(stored.trainStopsFromBefore).toBeUndefined();
});

it("leaves games from before and in a room as they are", () => {
    for (const key of ["mapGeoLocation", "polyGeoJSON", "room", "questions"]) {
        const stored = phone({ [key]: "{}" });
        expect(kinds(stored)).toEqual(TRAIN_STATIONS);
        expect(stored.trainStopsFromBefore).toBe("true");
    }
});

it("does not touch a choice", () => {
    const chosen = JSON.stringify(["[highway=bus_stop]"]);
    const stored = phone({ displayHidingZonesOptions: chosen, room: "{}" });
    expect(stored.displayHidingZonesOptions).toBe(chosen);
    expect(stored.trainStopsFromBefore).toBeUndefined();
});
