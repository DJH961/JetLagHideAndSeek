import { describe, expect, it } from "vitest";

import {
    hasSmallStops,
    isKind,
    isSmallStop,
    kindsOn,
    STATION_KINDS,
    switchKind,
    switchSmallStops,
} from "@/maps/stationKinds";
import { matchesFilter } from "@/maps/stations";

const found = (filters: string[], tags: Record<string, string>) =>
    filters.some((x) => matchesFilter(tags, x));
const TRAIN = { railway: "station" };
const METRO = { railway: "station", subway: "yes" };
const SMALL = { railway: "halt" };
const LIGHT = { railway: "halt", light_rail: "yes" };
const BUS = { highway: "bus_stop" };

describe("the kinds of stations", () => {
    it("says what older filters really find", () => {
        expect([...kindsOn(["[railway=station]"])]).toEqual([
            "train",
            "metro",
            "lightRail",
        ]);
        expect([...kindsOn(["[railway=station][subway!=yes]"])]).toEqual([
            "train",
            "lightRail",
        ]);
        expect(kindsOn(["[railway=stop]"]).size).toBe(0);
    });

    it("leaves out metro alone, which was a train station before", () => {
        const next = switchKind(["[railway=station]"], "metro", false);
        expect(found(next, METRO)).toBe(false);
        expect(found(next, TRAIN)).toBe(true);
        expect(found(next, LIGHT)).toBe(true);
        expect(switchKind(next, "metro", true)).toEqual(["[railway=station]"]);
    });

    it("does not touch the other kinds", () => {
        const before = ["[railway=station]", "[railway=stop]"];
        const next = switchKind(before, "bus", true);
        expect(next).toEqual([...before, "[highway=bus_stop]"]);
        expect(switchKind(next, "bus", false)).toEqual(before);
    });

    it("switches every kind on and off again", () => {
        for (const kind of STATION_KINDS) {
            const on = switchKind([], kind, true);
            expect([...kindsOn(on)]).toEqual([kind]);
            expect(switchKind(on, kind, false)).toEqual([]);
        }
    });

    it("has small train stops as a kind of their own", () => {
        const before = ["[railway=station]"];
        expect(hasSmallStops(before)).toBe(false);
        const all = ["[railway=station]", "[railway=halt]"];
        expect(switchSmallStops(before, true)).toEqual(all);
        expect(switchSmallStops(all, false)).toEqual(before);
        // Another kind does not bring back what was left out
        const noMetro = switchKind(before, "metro", false);
        expect(hasSmallStops(noMetro)).toBe(false);
        expect(found(switchSmallStops(noMetro, true), SMALL)).toBe(true);
        expect(hasSmallStops(switchKind(all, "metro", false))).toBe(true);
        expect(hasSmallStops(switchKind([], "train", true))).toBe(true);
        expect(isSmallStop(SMALL)).toBe(true);
        expect(isSmallStop(LIGHT)).toBe(false);
    });

    it("knows the kind of a stop by its tags", () => {
        expect(isKind(METRO, "metro")).toBe(true);
        expect(isKind(METRO, "train")).toBe(false);
        expect(isKind(LIGHT, "lightRail")).toBe(true);
        expect(isKind(BUS, "bus")).toBe(true);
    });
});
