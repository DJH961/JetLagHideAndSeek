import { describe, expect, it } from "vitest";

import { seekerPoints, seekerTeams, type TeamPoint } from "@/lib/seekersOnMap";
import { LOCATION_FRESH_MS, type Player } from "@/lib/share/gameRoom";
import { splitOff, splitText, teamText } from "@/lib/team";

const now = 10_000_000;
/** `east` metres from a corner, along a street. */
const seeker = (name: string, east?: number, more: Partial<Player> = {}) =>
    ({
        clientId: name,
        name,
        role: "seeker",
        seenAt: now,
        isMe: false,
        ...(east !== undefined && {
            location: {
                lat: 0,
                lng: 6 + east / 111_195,
                accuracy: 5,
                at: now,
            },
        }),
        ...more,
    }) as Player;
const old = (p: Player): Player => ({
    ...p,
    location: { ...p.location!, at: now - LOCATION_FRESH_MS },
});

describe("a team", () => {
    it("is named in a few words", () => {
        expect(teamText([])).toBe("");
        expect(teamText(["Ann"])).toBe("Ann");
        expect(teamText(["Ann", "Ben", "Cleo"])).toBe("Ann, Ben and Cleo");
        expect(teamText([..."ABCDEFG"])).toBe("A, B and 5 more");
    });

    it("is one marker with all their names", () => {
        const list = [0, 100, 200, 300, 5000].map((m, i) =>
            seeker("ABCDE"[i], m),
        );
        const points = seekerPoints(list, now);
        expect(points.map((p) => [p.player.names.join(""), p.label])).toEqual([
            ["ABCD", "4 of 5 seekers\nA, B, C and D"],
            ["E", "E"],
        ]);
        // Zoomed out, where they would cover each other
        expect(seekerPoints(list, now, { within: 6000 })).toHaveLength(1);
        // On either side of the zone's border
        const split = seekerPoints(list, now, { inside: new Set(["B"]) });
        expect(split.map((p) => p.player.names.join(""))).toEqual([
            "B",
            "A",
            "CD",
            "E",
        ]);
    });

    it("keeps old locations and my own out of it", () => {
        const list = [
            seeker("A", 0),
            old(seeker("B", 10)),
            seeker("Me", 0, { isMe: true }),
        ];
        expect(
            seekerPoints(list, now).map((p) => [
                p.player.names.join(""),
                p.player.stale,
            ]),
        ).toEqual([
            ["A", false],
            ["B", true],
        ]);
    });

    it("counts the newest location of a group", () => {
        const quiet = seeker("A", 0);
        quiet.location!.at = now - 3 * 60_000;
        const [point] = seekerPoints([quiet, seeker("B", 50)], now);
        expect(point.label).toBe("A and B");
        expect(point.lng).toBeCloseTo(6 + 50 / 111_195, 6);
    });

    it("is one marker with old ones which it would cover", () => {
        const at = (list: Player[], inside: string[] = []) =>
            seekerPoints(list, now, {
                cover: 200,
                inside: new Set(inside),
            }).map((p) => [p.label, p.player.stale]);
        const list = [old(seeker("A", 0)), seeker("B", 10), seeker("C", 20)];
        // Faded only if all are old; the old ones are told apart
        expect(at(list)).toEqual([["B and C\nA, 5 min ago", false]]);
        expect(at([list[0], old(seeker("D", 30))])[0][1]).toBe(true);
        expect(at([list[0], seeker("E", 900)])).toHaveLength(2);
        // The hiders' zone still counts its own
        expect(at([seeker("B", 0), seeker("C", 20)], ["C"])).toEqual([
            ["C", false],
            ["B", false],
        ]);
        // Where the current ones are, not the old one
        expect(seekerPoints(list, now, { cover: 200 })[0].lng).toBeCloseTo(
            6 + 10 / 111_195,
            7,
        );
    });

    it("is all of them only if every seeker is there now", () => {
        const pin = (...list: Player[]) => seekerPoints(list, now)[0];
        const three = ["A", "B", "C"].map((name) => seeker(name, 0));
        expect(pin(...three).player.all).toBe(true);
        expect(pin(...three).label).toBe("All 3 seekers\nA, B and C");
        for (const other of [
            seeker("D"),
            old(seeker("D", 0)),
            seeker("D", 900),
        ]) {
            const point = pin(...three, other);
            expect(point.player.all).toBe(false);
            expect(point.label).toContain("3 of 4 seekers\nA, B and C");
        }
        // I count too, where I share my place
        const me = (east?: number) => seeker("Me", east, { isMe: true });
        expect(pin(...three, me(0)).label).toBe(
            "All 4 seekers\nA, B, C and you",
        );
        expect(pin(...three, me()).player.all).toBe(false);
        expect(pin(three[0], me(0)).player.names).toEqual(["A"]);
    });

    it("keeps its marker and its members while the GPS jumps", () => {
        const at = (a: number, c: number, before?: TeamPoint[]) =>
            seekerPoints(
                [seeker("A", a), seeker("B", 0), seeker("C", c)],
                now,
                { before },
            );
        // Too far to join, but not to stay
        expect(at(0, 180)).toHaveLength(2);
        const joined = at(0, 140);
        expect(joined).toHaveLength(1);
        const stayed = at(0, 180, joined);
        expect(stayed).toHaveLength(1);
        const left = at(0, 210, stayed);
        expect(left.map((p) => p.members.join(""))).toEqual(["AB", "C"]);
        expect(at(0, 180, left)).toHaveLength(2);
        // Without A the marker goes on with another leader
        const without = at(900, 0, stayed);
        const rest = without.find((p) => p.members.includes("B"))!;
        expect([rest.id, rest.leader]).toEqual([stayed[0].id, "B"]);
        expect(new Set(without.map((p) => p.id)).size).toBe(2);
        // A is back: the place stays that of B
        const [back] = at(0, 0, without);
        expect([back.id, back.leader]).toEqual([stayed[0].id, "B"]);
    });

    it("has one distance, split at the border of the zone", () => {
        const far = (name: string, metres: number | null, stale = false) => ({
            clientId: name,
            name,
            metres,
            place:
                metres === null ? null : { lat: 0, lng: 6 + metres / 111_195 },
            age: 0,
            stale,
        });
        const names = (inside: string[]) =>
            seekerTeams(
                [
                    far("A", 470),
                    far("B", 550),
                    far("C", 560, true),
                    far("D", null),
                    far("E", null),
                ],
                new Set(inside),
            ).map((g) => g.seekers.map((s) => s.name).join(""));
        expect(names([])).toEqual(["AB", "C", "DE"]);
        expect(names(["A"])).toEqual(["A", "B", "C", "DE"]);
    });

    it("is split up when some are far away", () => {
        const me = seeker("Me", 0, { isMe: true });
        // A chain over a long platform is still together
        const near = [me, seeker("A", 400), seeker("B", 800)];
        expect(splitOff(near, now)).toBeNull();
        const split = splitOff([...near, seeker("C", 3000)], now)!;
        expect(split.names).toEqual(["C"]);
        expect(split.metres).toBeCloseTo(2200, -2);
        expect(splitText(split)).toBe("C is 2.2 km away");
        // Neither an old location nor none says that somebody left
        expect(
            splitOff([...near, old(seeker("C", 3000)), seeker("D")], now),
        ).toBeNull();
        // Seen from a phone which shares no location: those who left the rest
        expect(
            splitOff([seeker("A", 0), seeker("B", 0), seeker("C", 3000)], now)!
                .names,
        ).toEqual(["C"]);
    });
});
