import * as turf from "@turf/turf";
import { describe, expect, it, vi } from "vitest";

const { getOverpassData } = vi.hoisted(() => ({ getOverpassData: vi.fn() }));

vi.mock("@/maps/api", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/maps/api")>()),
    getOverpassData,
}));

import {
    askedAbout,
    lineFor,
    linesAt,
    lineText,
    loadLines,
    loadStopOrder,
} from "@/maps/lines";

const stop = (id: string, lng: number, tags = {}) => ({
    ...turf.point([lng, 49.6]),
    properties: { id, name: id, ...tags },
});
const route = (route: string, ref: string, colour?: string) => ({
    type: "relation",
    tags: { route, ref, colour },
});
const node = (id: number, lon: number) => ({
    type: "node",
    id,
    lat: 49.6,
    lon,
});

describe("lines", () => {
    const tram = stop("node/1", 6.1);
    const bus = stop("node/2", 6.101);
    const train = stop("node/3", 6.2, { railway: "station" });
    const hamilius = { ...tram, stops: [tram, bus] };

    it("joins both directions and sorts trams, buses and trains", async () => {
        getOverpassData.mockResolvedValue({
            elements: [
                route("bus", "10"),
                node(2, 6.101),
                route("bus", "2"),
                node(2, 6.101),
                route("tram", "T1", "#64318F"),
                node(1, 6.1),
                route("tram", "T1"),
                node(1, 6.1),
                route("train", "RE11"),
                node(99, 6.202),
                route("bus", "far away"),
                node(98, 6.5),
            ],
        });
        const lines = await loadLines([hamilius, train]);
        expect(lines.map((x) => x.id)).toEqual([
            "tram T1",
            "bus 2",
            "bus 10",
            "train RE11",
        ]);
        expect(lines[0].color).toBe("#64318F");
        // A train's stop on the track belongs to the station next to it
        expect(linesAt(lines, train).map((x) => x.ref)).toEqual(["RE11"]);
        expect(linesAt(lines, hamilius).map((x) => x.ref)).toEqual([
            "T1",
            "2",
            "10",
        ]);
        // With the tram stop ruled out, only its buses are left
        expect(
            linesAt(lines, { ...hamilius, stops: [bus] }).map((x) => x.ref),
        ).toEqual(["2", "10"]);
    });

    it("orders stops along the direction with the most of them", async () => {
        const places = [
            stop("node/1", 6.1),
            stop("node/2", 6.11),
            stop("node/3", 6.12),
        ];
        getOverpassData.mockResolvedValueOnce({
            elements: [
                { ...route("tram", "T1"), id: 70 },
                node(1, 6.1),
                { ...route("tram", "T1"), id: 71 },
                node(1, 6.1),
                node(2, 6.11),
                node(3, 6.12),
            ],
        });
        const [line] = await loadLines(places);
        expect(line.route.id).toBe(71);

        getOverpassData.mockResolvedValueOnce({
            elements: [
                {
                    members: [
                        { type: "node", ref: 3 },
                        { type: "way", ref: 1 },
                        { type: "node", ref: 1 },
                        { type: "node", ref: 50 },
                        { type: "node", ref: 2 },
                    ],
                },
            ],
        });
        await expect(loadStopOrder(line)).resolves.toEqual([
            "node/3",
            "node/1",
            "node/2",
        ]);
    });

    describe("questions", () => {
        const places = [
            hamilius,
            stop("node/5", 6.13, { highway: "bus_stop" }),
            stop("node/6", 6.14, { highway: "bus_stop" }),
        ];
        const ask = async (type: string, line?: string) => {
            getOverpassData.mockResolvedValue({
                elements: [
                    route("tram", "T1"),
                    node(1, 6.1),
                    route("bus", "14"),
                    node(2, 6.101),
                    route("bus", "19"),
                    node(5, 6.13),
                    route("bus", "20"),
                    node(6, 6.14),
                ],
            });
            const asked = await askedAbout(places, { type, line });
            return asked && [...asked.stops].sort();
        };

        it("counts a whole station when the line stops at one location", async () => {
            // Hiders at the tram stop also say yes to bus 14
            expect(await ask("same-line", "bus 14")).toEqual([
                "node/1",
                "node/2",
            ]);
        });

        it("groups lines by tens, of the same transport", async () => {
            expect(await ask("same-line-group", "bus 11")).toEqual([
                "node/1",
                "node/2",
                "node/5",
            ]);
            expect(await ask("same-line-group", "tram 14")).toBeNull();
        });

        it("asks for a transport even without line data", async () => {
            const tagged = [
                {
                    ...hamilius,
                    stops: [stop("node/1", 6.1, { railway: "tram_stop" }), bus],
                },
                places[1],
            ];
            getOverpassData.mockRejectedValue(new Error("offline"));
            const asked = await askedAbout(tagged, {
                type: "same-mode",
                line: "tram",
            });
            expect([...asked!.stops].sort()).toEqual(["node/1", "node/2"]);
        });

        it("does nothing without a known line", async () => {
            expect(await ask("same-line")).toBeNull();
            expect(await ask("same-line", "bus 999")).toBeNull();
        });

        it("names and converts lines", () => {
            expect(lineText({ type: "same-line", line: "bus 14" })).toBe(
                "Bus 14",
            );
            expect(lineText({ type: "same-line-group", line: "bus 4" })).toBe(
                "Bus lines 1 to 9",
            );
            expect(lineFor("same-mode", "bus 14")).toBe("bus");
            expect(lineFor("same-line-group", "tram T1")).toBeUndefined();
            expect(lineFor("same-line", "bus")).toBeUndefined();
        });
    });
});
