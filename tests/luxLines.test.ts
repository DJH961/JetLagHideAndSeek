import { readFileSync } from "node:fs";

import * as turf from "@turf/turf";
import _ from "lodash";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getOverpassData, cacheFetch } = vi.hoisted(() => ({
    getOverpassData: vi.fn(),
    cacheFetch: vi.fn(),
}));
vi.mock("@/maps/api", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/maps/api")>()),
    getOverpassData,
    cacheFetch,
}));

import { coordinatesText, mapsPointUrl, mapsRouteUrl } from "@/lib/googleMaps";
import { parseCoordinates } from "@/lib/parseCoordinates";
import {
    type AreaLines,
    areaRelation,
    areaWay,
    decodeWay,
} from "@/maps/areaLines";
import { loadLines, loadStopOrder, loadStopOrders } from "@/maps/lines";

const text = readFileSync("public/areas/luxembourg/lines.json", "utf8");
const data = JSON.parse(text) as AreaLines;

const place = (id: string, lat: number, lng: number, tags = {}) => ({
    ...turf.point([lng, lat]),
    properties: { id, name: id, ...tags },
});

const metres = ([a, b]: number[], [c, d]: number[]) =>
    Math.hypot(a - c, (b - d) * 0.6461) * 111_195;

/** From a point to the nearest piece of the paths. */
const away = (p: number[], paths: number[][][]) => {
    let best = Infinity;
    const [x, y] = [p[1] * 0.6461, p[0]];
    for (const path of paths) {
        for (let i = 1; i < path.length; i++) {
            const [ax, ay] = [path[i - 1][1] * 0.6461, path[i - 1][0]];
            const [dx, dy] = [path[i][1] * 0.6461 - ax, path[i][0] - ay];
            const size = dx * dx + dy * dy;
            const t = size
                ? _.clamp(((x - ax) * dx + (y - ay) * dy) / size, 0, 1)
                : 0;
            best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
        }
    }
    return best * 111_195;
};

const modeOf = (route: string) =>
    ["bus", "tram"].includes(route) ? route : "train";

describe("the lines of Luxembourg", () => {
    beforeEach(() => {
        getOverpassData.mockReset().mockRejectedValue(new Error("no server"));
        cacheFetch.mockReset().mockImplementation(async () => {
            return new Response(text);
        });
    });

    it("run past all their stops", () => {
        const stops: Record<string, number[][]> = {};
        for (const [, route, ref, , own] of data.relations) {
            const id = `${modeOf(route)} ${ref}`;
            (stops[id] ??= []).push(...own.map((i) => data.nodes[i].slice(1)));
        }
        const off: string[] = [];
        for (const [id, own] of Object.entries(stops)) {
            const way = areaWay(data, id);
            if (!way) continue;
            const far = _.uniqBy(own, String).filter(
                (p) => away(p, [...way.main, ...way.branches]) > 100,
            );
            if (far.length) off.push(`${id}: ${far.length}`);
        }
        // One stop each which the map has away from its line's streets
        expect(off.sort()).toEqual(["bus 174: 1", "bus 212: 1", "bus 741: 1"]);
    }, 60_000);

    it("have a way for every train and tram", () => {
        const ids = _.uniq(
            data.relations
                .filter(
                    ([, route, , , stops]) => route !== "bus" && stops.length,
                )
                .map(([, route, ref]) => `${modeOf(route)} ${ref}`),
        );
        expect(ids).toContain("train CFL-1");
        expect(ids.filter((id) => !areaWay(data, id)?.main.length)).toEqual([]);
    });

    it("have no long straight jumps on the CFL's rails", () => {
        for (const id of Object.keys(data.shapes)) {
            if (!id.startsWith("train CFL") && !id.startsWith("tram")) continue;
            const { main, branches } = areaWay(data, id)!;
            for (const path of [...main, ...branches]) {
                for (let i = 1; i < path.length; i++) {
                    // The longest straight tunnels and tracks
                    expect(metres(path[i - 1], path[i])).toBeLessThan(2500);
                }
            }
        }
    });

    it("need no map server", async () => {
        const [, route, , , stops] = data.relations.find(
            ([, , ref]) => ref === "T1",
        )!;
        expect(route).toBe("tram");
        const places = _.uniq(stops).map((i) => {
            const [id, lat, lng] = data.nodes[i];
            return place(`node/${id}`, lat, lng, { railway: "tram_stop" });
        });
        const lines = await loadLines(places);
        const tram = lines.find((x) => x.id === "tram T1")!;
        const order = await loadStopOrder(tram);
        expect(order.length).toBeGreaterThan(20);
        const orders = await loadStopOrders([tram]);
        expect(orders.get("tram T1")).toEqual(order);
        expect(areaRelation(data, tram.route.id)).not.toBeNull();
        expect(getOverpassData).not.toHaveBeenCalled();
    });

    it("ask the map server abroad", async () => {
        getOverpassData.mockResolvedValue({ elements: [] });
        await loadLines([place("node/1", 48.85, 2.35)]);
        expect(getOverpassData).toHaveBeenCalled();
    });

    it("reads encoded ways", () => {
        expect(decodeWay("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).toEqual([
            [38.5, -120.2],
            [40.7, -120.95],
            [43.252, -126.453],
        ]);
    });
});

describe("Google Maps links", () => {
    const at = { lat: 49.6117012, lng: 6.13190049 };

    it("open the place and the way there", () => {
        expect(mapsPointUrl(at)).toBe(
            "https://www.google.com/maps/search/?api=1&query=49.6117%2C6.1319",
        );
        expect(mapsRouteUrl(at)).toBe(
            "https://www.google.com/maps/dir/?api=1&destination=49.6117%2C6.1319&travelmode=transit",
        );
    });

    it("can be pasted back into the app", () => {
        const read = { lat: 49.6117, lng: 6.1319 };
        expect(parseCoordinates(mapsPointUrl(at))).toEqual(read);
        expect(parseCoordinates(coordinatesText(at))).toEqual(read);
    });
});
