import { beforeEach, describe, expect, it, vi } from "vitest";

const stores = vi.hoisted(() => {
    const stores = new Map<string, Map<string, Response>>();
    (globalThis as any).caches = {
        open: async (name: string) => {
            if (!stores.has(name)) stores.set(name, new Map());
            const store = stores.get(name)!;
            return {
                match: async (url: string) => store.get(url)?.clone(),
                put: async (url: string, r: Response) => void store.set(url, r),
                delete: async (url: string) => store.delete(url),
                keys: async () => [...store.keys()],
            };
        },
    };
    return stores;
});

import {
    disabledStations,
    displayHidingZonesOptions,
    mapGeoLocation,
} from "@/lib/context";
import {
    importPrepared,
    prepareArea,
    preparedData,
    prepareRun,
} from "@/lib/prepareArea";
import { findTentacleLocations } from "@/maps/api";
import { loadLines, loadStopOrder } from "@/maps/lines";
import { loadStations } from "@/maps/stations";

const stop = (id: number, lon: number, tags: Record<string, string>) => ({
    type: "node",
    id,
    lat: 49.6,
    lon,
    tags: { name: `S${id}`, ...tags },
});

const METRO = 'route~"^(subway|light_rail)$"';

const respond = (query: string): unknown[] => {
    if (query.includes(METRO)) return [];
    if (query.includes("out geom")) {
        const corners = [
            [6.07, 49.57],
            [6.2, 49.57],
            [6.2, 49.65],
            [6.07, 49.65],
            [6.07, 49.57],
        ];
        return [
            {
                type: "way",
                id: 1,
                tags: { area: "yes" },
                nodes: [1, 2, 3, 4, 1],
                geometry: corners.map(([lon, lat]) => ({ lon, lat })),
            },
        ];
    }
    if (query.includes("foreach")) {
        return [
            { type: "relation", id: 70, tags: { route: "tram", ref: "T1" } },
            { type: "node", id: 2, lat: 49.6, lon: 6.11 },
            { type: "relation", id: 71, tags: { route: "bus", ref: "2" } },
            { type: "node", id: 3, lat: 49.6, lon: 6.12 },
        ];
    }
    if (query.includes("out body")) {
        const ids = query.match(/relation\((?:id:)?([\d,]+)\)/)![1];
        return ids.split(",").map((id) => ({
            type: "relation",
            id: Number(id),
            tags: { name: "long" },
            members: [{ type: "node", ref: id === "70" ? 2 : 3, role: "stop" }],
        }));
    }
    if (query.includes("[railway=station](")) {
        return [
            stop(1, 6.1, { railway: "station" }),
            stop(2, 6.11, { railway: "tram_stop" }),
            stop(3, 6.12, { highway: "bus_stop" }),
        ];
    }
    return [];
};

const queryOf = (url: string) => decodeURIComponent(url.split("?data=")[1]);
const fetchMock = vi.fn(
    async (url: string) =>
        new Response(JSON.stringify({ elements: respond(queryOf(url)) })),
);

beforeEach(() => {
    stores.forEach((store) => store.clear());
    fetchMock.mockClear();
    vi.stubGlobal("fetch", fetchMock);
    preparedData.set(null);
    disabledStations.set([]);
    displayHidingZonesOptions.set(["[railway=station]"]);
    const location = mapGeoLocation.get();
    mapGeoLocation.set({
        ...location,
        properties: { ...location.properties, osm_id: 1, osm_type: "W" },
    });
});

describe("prepared data", () => {
    it("lets another phone prepare and toggle types offline", async () => {
        await prepareArea();
        expect(prepareRun.get()?.failures).toBeUndefined();
        const orders = fetchMock.mock.calls
            .map(([url]) => queryOf(url))
            .filter((x) => x.includes("out body"));
        expect(orders).toEqual([
            // The metro lines, once
            expect.stringContaining(METRO),
            "[out:json][timeout:25];relation(id:70,71);out body;",
        ]);
        const { items } = preparedData.get()!;
        // Nothing but the area: no positions of players
        expect(items.some((x) => /around|is_in/.test(x.query))).toBe(false);

        stores.forEach((store) => store.clear());
        fetchMock.mockClear();
        fetchMock.mockRejectedValue(new TypeError("offline"));
        preparedData.set(null);
        expect(await importPrepared(JSON.parse(JSON.stringify(items)))).toBe(
            items.length,
        );
        await prepareArea();
        expect(prepareRun.get()?.failures).toBeUndefined();

        displayHidingZonesOptions.set([
            "[railway=tram_stop]",
            "[highway=bus_stop]",
        ]);
        const stations = await loadStations();
        expect(stations.map((x) => x.properties.id)).toEqual([
            "node/2",
            "node/3",
        ]);
        const lines = await loadLines(stations);
        expect(await loadStopOrder(lines[0])).toEqual(["node/2"]);
        expect(await loadStopOrder(lines[1])).toEqual(["node/3"]);
        await findTentacleLocations({
            lat: 49.6,
            lng: 6.13,
            radius: 1,
            unit: "miles",
            locationType: "museum",
        });
        // Heights, land and the app's own files are no map server's
        const asked = fetchMock.mock.calls.map(([url]) => String(url));
        expect(asked.filter((x) => x.includes("interpreter"))).toEqual([]);
    });

    it("rejects bad items", async () => {
        const item = {
            query: "q",
            cacheType: "jlhs-map-generator-cache",
            fixedHost: false,
            text: '{"elements":[]}',
        };
        expect(await importPrepared("nonsense")).toBe(0);
        expect(
            await importPrepared([
                null,
                { ...item, cacheType: "other" },
                { ...item, query: 1 },
                { ...item, text: "{" },
                { ...item, text: "{}" },
                {
                    ...item,
                    text: '{"elements":[],"remark":"runtime error: x"}',
                },
            ]),
        ).toBe(0);
        expect(
            await importPrepared([{ ...item, url: "https://evil.test" }]),
        ).toBe(1);
        const keys = [...stores.values()].flatMap((x) => [...x.keys()]);
        expect(keys).toEqual([
            "https://overpass-api.de/api/interpreter?data=q",
        ]);
    });
});
