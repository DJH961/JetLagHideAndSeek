import * as turf from "@turf/turf";
import { describe, expect, it } from "vitest";

import { seekersInZone } from "@/lib/share/endgame";
import { LOCATION_FRESH_MS, type Player } from "@/lib/share/gameRoom";

const station = { id: "s", name: "Central", lat: 49.6, lng: 6.13 };
const NOW = 10_000_000;

/** A seeker so many metres north of the station. */
const seeker = (
    clientId: string,
    metres: number,
    { age = 0, ...rest }: Partial<Player> & { age?: number } = {},
): Player => {
    const [lng, lat] = turf.destination([station.lng, station.lat], metres, 0, {
        units: "meters",
    }).geometry.coordinates;
    return {
        clientId,
        name: clientId,
        role: "seeker",
        isMe: false,
        seenAt: NOW,
        location: { lat, lng, accuracy: 10, at: NOW - age },
        ...rest,
    };
};

const check = (players: Player[], inside?: Set<string>) =>
    seekersInZone({
        players,
        station,
        radius: 0.5,
        unit: "kilometers",
        now: NOW,
        inside,
    });

const ids = (players: Player[], inside?: Set<string>) =>
    check(players, inside).map((s) => s.clientId);

describe("seekersInZone", () => {
    it("gives name, distance and age, nearest first", () => {
        const found = check([seeker("Ana", 320, { age: 5000 })]);
        expect(found).toHaveLength(1);
        expect(found[0]).toMatchObject({ name: "Ana", age: 5000 });
        expect(found[0].metres).toBeCloseTo(320, 0);
        expect(ids([seeker("far", 400), seeker("near", 100)])).toEqual([
            "near",
            "far",
        ]);
    });

    it("counts the radius as inside", () => {
        expect(ids([seeker("a", 499.9), seeker("b", 501)])).toEqual(["a"]);
    });

    it("keeps who was inside until radius + 50 m", () => {
        const players = [seeker("a", 540), seeker("b", 560)];
        expect(ids(players)).toEqual([]);
        expect(ids(players, new Set(["a", "b"]))).toEqual(["a"]);
    });

    it("ignores old locations, hiders, myself and unshared ones", () => {
        expect(
            ids([
                seeker("old", 10, { age: LOCATION_FRESH_MS }),
                seeker("hider", 10, { role: "hider" }),
                seeker("me", 10, { isMe: true }),
                seeker("none", 10, { location: undefined }),
            ]),
        ).toEqual([]);
    });

    it("needs a station and a radius", () => {
        const players = [seeker("a", 10)];
        const base = { players, unit: "miles" as const, now: NOW };
        expect(seekersInZone({ ...base, station: null, radius: 1 })).toEqual(
            [],
        );
        expect(seekersInZone({ ...base, station, radius: 0 })).toEqual([]);
    });
});
