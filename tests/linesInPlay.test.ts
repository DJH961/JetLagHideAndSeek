import * as turf from "@turf/turf";
import { describe, expect, it } from "vitest";

import { lineEnds, stationsPerLine } from "@/components/stations/linesInPlay";
import type { StationCircle, StationPlace } from "@/maps/api";
import type { Line } from "@/maps/lines";

const place = (id: string, name: string): StationPlace => ({
    ...turf.point([6.1, 49.6]),
    properties: { id, name },
});
const circle = (station: StationPlace) =>
    ({ properties: station }) as StationCircle;
const line = (ref: string, ...stops: string[]): Line => ({
    id: `train ${ref}`,
    ref,
    mode: "train",
    stops: new Set(stops),
    route: { id: 1, stops: new Map() },
});

describe("lines in play", () => {
    const a = place("node/1", "Wasserbillig");
    const b = place("node/2", "Mersch");
    const lines = [
        line("1", "node/1", "node/2"),
        line("2", "node/2"),
        line("3", "node/9"),
    ];

    it("counts the stations still possible of each line", () => {
        const counts = stationsPerLine(lines, [circle(a), circle(b)], []);
        expect([...counts!.values()]).toEqual([2, 1, 0]);
    });

    it("leaves disregarded stations out", () => {
        const counts = stationsPerLine(
            lines,
            [circle(a), circle(b)],
            ["node/2"],
        );
        expect([...counts!.values()]).toEqual([1, 0, 0]);
    });

    it("says nothing while no stations are worked out", () => {
        expect(stationsPerLine(lines, [], [])).toBeNull();
    });

    it("names the ends of a line by the stations of the game", () => {
        const places = [a, b];
        expect(lineEnds(["node/1", "node/7", "node/2"], places)).toBe(
            "Wasserbillig – Mersch",
        );
        expect(lineEnds(["node/1", "node/2", "node/1"], places)).toBe(
            "Wasserbillig – Mersch – Wasserbillig",
        );
        expect(lineEnds(["node/2"], places)).toBe("Only Mersch");
        expect(lineEnds(["node/7"], places)).toBe("");
    });
});
