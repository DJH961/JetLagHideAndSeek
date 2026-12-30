import * as turf from "@turf/turf";
import { beforeEach, expect, test, vi } from "vitest";

import { inPack, packById } from "@/lib/areas";
import {
    additionalMapGeoLocations,
    disabledStations,
    displayHidingZonesOptions,
    mapGeoLocation,
    mergeDuplicates,
    polyGeoJSON,
} from "@/lib/context";
import { determineMapBoundaries } from "@/maps/api";
import { loadAllStations } from "@/maps/stations";
import { TRAIN_FILTERS, trainStationIds } from "@/maps/trainStations";

const service = JSON.parse(
    (await import("node:fs")).readFileSync(
        "public/areas/luxembourg/service.json",
        "utf8",
    ),
);

const pack = packById("luxembourg")!;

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
            osm_id: pack.relation!,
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
        expect(inPack(pack, lat, lng)).toBe(true);
    }
    expect(fetch).not.toHaveBeenCalled();
});
