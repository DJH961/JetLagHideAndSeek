import { describe, expect, it } from "vitest";

import {
    firstCells,
    restText,
    seekerCells,
} from "@/components/tabs/seekerCellTexts";
import { type SeekerDistance, seekerTeams } from "@/lib/seekersOnMap";

const MIN = 60_000;
/** `metres` north of a spot, with an age in minutes. */
const at = (
    name: string,
    metres: number | null,
    age = 0,
    stale = age >= 10,
): SeekerDistance => ({
    clientId: name,
    name,
    metres,
    place: metres === null ? null : { lat: 49 + metres / 111_195, lng: 6 },
    age: age * MIN,
    stale,
});
const cells = (list: SeekerDistance[], inside: string[] = []) =>
    seekerCells(seekerTeams(list, new Set(inside)));
const said = (...args: Parameters<typeof cells>) =>
    cells(...args).map((c) => [c.state, c.note]);

describe("the cells of the seekers", () => {
    it("put those in the zone first, old ones after, no location last", () => {
        const list = [
            at("Gone", null),
            at("Old", 100, 12),
            at("Far", 5000),
            at("Near", 300),
            at("In", 470),
        ];
        expect(said(list, ["In"])).toEqual([
            ["zone", "In"],
            ["fresh", "Near, outside"],
            ["fresh", "Far, outside"],
            ["old", "Old, 12 min ago"],
            ["none", "Gone, no location"],
        ]);
        // The same from any order
        expect(
            seekerCells(seekerTeams(list, new Set(["In"])).reverse()).map(
                (c) => c.state,
            ),
        ).toEqual(["zone", "fresh", "fresh", "old", "none"]);
    });

    it("say which is nearest, and split at the border", () => {
        expect(said([at("Ben", 3400), at("Ann", 2100)])).toEqual([
            ["fresh", "Ann, nearest"],
            ["fresh", "Ben"],
        ]);
        expect(said([at("Ann", 470), at("Ben", 550)], ["Ann"])).toHaveLength(2);
    });

    it("give a single group the whole row", () => {
        const [one] = cells([at("Ann", 2100), at("Ben", 2150)]);
        expect([one.wide, one.note]).toEqual([true, "Ann and Ben, live"]);
        expect(said([at("Ann", 2100), at("Ben", null)])).toEqual([
            ["fresh", "Ann, live"],
            ["none", "Ben, no location"],
        ]);
    });

    it("stay short with many", () => {
        const many = Array.from({ length: 8 }, (_, i) => at(`P${i}`, 900 + i));
        expect(cells(many)[0].note).toBe("P0, P1 and 6 more, live");
        expect(cells([...many, at("Far", 9000)])[0].note).toBe("P0 and 7 more");
    });

    it("are four at most, with the others counted", () => {
        const far = Array.from({ length: 7 }, (_, i) =>
            at(`P${i}`, 1000 * (i + 1)),
        );
        const first = (n: number, inside: string[] = []) =>
            firstCells(seekerTeams(far.slice(0, n), new Set(inside)));
        expect(first(4).rest).toBeNull();
        expect(first(3).cells[0].wide).toBe(true);

        const { cells: shown, rest } = first(7, ["P5"]);
        expect(shown.map((c) => c.names[0])).toEqual(["P5", "P0", "P1", "P2"]);
        expect(shown.some((c) => c.wide)).toBe(false);
        expect(rest).toEqual({ seekers: 3, inZone: 0 });
        expect(restText(rest!)).toEqual({ title: "3 more seekers" });

        const inside = first(7, ["P0", "P1", "P2", "P3", "P4", "P5"]).rest!;
        expect(restText(inside)).toEqual({
            title: "3 more seekers",
            hint: "2 of them in your zone",
        });
        expect(restText({ seekers: 1, inZone: 1 })).toEqual({
            title: "1 more seeker",
            hint: "In your zone",
        });
    });

    it("never call an old one in or outside", () => {
        expect(said([at("Ann", 80, 20)], ["Ann"])).toEqual([
            ["old", "Ann, 20 min ago"],
        ]);
        expect(cells([])).toEqual([]);
    });
});
