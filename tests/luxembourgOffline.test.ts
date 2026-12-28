import * as turf from "@turf/turf";
import { beforeEach, expect, test, vi } from "vitest";

import {
    additionalMapGeoLocations,
    disabledStations,
    displayHidingZonesOptions,
    mapGeoLocation,
    mergeDuplicates,
    polyGeoJSON,
} from "@/lib/context";
import { determineMapBoundaries } from "@/maps/api";
import { inLuxembourg, LUXEMBOURG_ID } from "@/maps/luxembourg";
import { TRAIN_FILTERS, trainStationIds } from "@/maps/luxembourgTrains";
import { loadAllStations } from "@/maps/stations";

const service = JSON.parse(
    (await import("node:fs")).readFileSync("public/lux-service.json", "utf8"),
);

/** Somebody joins a national game while no map server replies. */
beforeEach(() => {
    vi.stubGlobal(
        "fetch",
        vi.fn(() => Promise.reject(new Error("no map server"))),
    );
    polyGeoJSON.set(null);
    additionalMapGeoLocations.set([]);
    disabledStations.set([]);
    mergeDuplicates.set(true);
    const place = mapGeoLocation.get();
    mapGeoLocation.set({
        ...place,
        properties: {
            ...place.properties,
            osm_id: LUXEMBOURG_ID,
            osm_type: "R",
            name: "Luxembourg",
        },
    } as typeof place);
    displayHidingZonesOptions.set(TRAIN_FILTERS);
});

test("the country's border needs no map server", async () => {
    const area = await determineMapBoundaries();
    expect(turf.area(area) / 1e6).toBeGreaterThan(2550);
    expect(turf.area(area) / 1e6).toBeLessThan(2620);
    expect(fetch).not.toHaveBeenCalled();
});

test("nor do its train stations", async () => {
    const stations = await loadAllStations();
    expect(trainStationIds(stations, service).size).toBe(66);
    for (const { geometry } of stations) {
        const [lng, lat] = geometry.coordinates;
        expect(inLuxembourg(lat, lng)).toBe(true);
    }
    expect(fetch).not.toHaveBeenCalled();
});
