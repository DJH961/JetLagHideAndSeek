import { describe, expect, it } from "vitest";

import {
    isKind,
    kindsOn,
    lacksHalts,
    STATION_KINDS,
    switchKind,
    withHalts,
} from "@/maps/stationKinds";
import { matchesFilter } from "@/maps/stations";

const found = (filters: string[], tags: Record<string, string>) =>
    filters.some((x) => matchesFilter(tags, x));
const TRAIN = { railway: "station" };
const METRO = { railway: "station", subway: "yes" };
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
        expect(switchKind(next, "metro", true)).toEqual([
            "[railway=station]",
            "[railway=halt]",
        ]);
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

    it("tells when small train stops are missing", () => {
        const before = ["[railway=station]"];
        expect(lacksHalts(before)).toBe(true);
        expect(withHalts(before)).toEqual([
            "[railway=station]",
            "[railway=halt]",
        ]);
        expect(lacksHalts(withHalts(before))).toBe(false);
        expect(lacksHalts(["[highway=bus_stop]"])).toBe(false);
    });

    it("knows the kind of a stop by its tags", () => {
        expect(isKind(METRO, "metro")).toBe(true);
        expect(isKind(METRO, "train")).toBe(false);
        expect(isKind(LIGHT, "lightRail")).toBe(true);
        expect(isKind(BUS, "bus")).toBe(true);
    });
});
