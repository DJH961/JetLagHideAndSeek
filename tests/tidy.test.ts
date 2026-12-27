import * as turf from "@turf/turf";
import { expect, it, vi } from "vitest";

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

import { mapGeoJSON } from "@/lib/context";
import { forgetAll, tidyUp } from "@/lib/tidy";
import { CacheType, writeCache } from "@/maps/api";

const put = (url: string, elements: unknown[], type = CacheType.CACHE) =>
    writeCache(url, new Response(JSON.stringify({ elements })), type);
const left = () => [...stores.values()].flatMap((x) => [...x.keys()]).sort();

it("keeps only the map data of the present area", async () => {
    await put("near", [{ type: "node", lat: 49.61, lon: 6.13 }]);
    await put("orders", [{ type: "relation", id: 1, members: [] }]);
    await put("new york", [{ center: { lat: 40.7, lon: -74 } }]);
    await put(
        "outline",
        [{ bounds: { minlat: 40, minlon: -75, maxlat: 41, maxlon: -73 } }],
        CacheType.PERMANENT_CACHE,
    );
    // Without an area nothing is touched
    await tidyUp();
    expect(left()).toHaveLength(4);
    mapGeoJSON.set(
        turf.featureCollection([
            turf.bboxPolygon([6.06, 49.56, 6.2, 49.69]),
        ]) as any,
    );
    await tidyUp();
    expect(left()).toEqual(["near", "orders"]);
    await forgetAll();
    expect(left()).toEqual([]);
});
