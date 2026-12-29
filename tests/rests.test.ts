import { describe, expect, it } from "vitest";

import {
    after,
    blockedBy,
    type GameClock,
    type HouseRules,
    overlap,
    pauseAt,
    timeLeft,
} from "@/lib/game/model";
import { follow, momentsOf, placeAt, placesNow } from "@/lib/game/places";
import {
    changeRests,
    isRest,
    restDues,
    restNews,
    restSpans,
    withRests,
} from "@/lib/game/rests";
import type { Player } from "@/lib/share/gameRoom";
import { planRests } from "@/lib/share/notify";

const MIN = 60_000;
/** Luxembourg is one hour ahead of UTC in winter. */
const at = (time: string, day = "2026-12-29") =>
    Date.parse(`${day}T${time}:00+01:00`);
const zone = "Europe/Luxembourg";
const clock = (over: Partial<GameClock> = {}) =>
    ({
        size: "large",
        hidingFrom: at("10:00"),
        hidingMinutes: 60,
        plannedMinutes: 60,
        seekFrom: null,
        foundAt: null,
        pauses: [],
        team: "A",
        hiders: [],
        ...over,
    }) as GameClock;
const rules = (over: Partial<HouseRules> = {}): HouseRules => ({
    veto: "block",
    rests: [{ from: "12:30", to: "13:15", zone }],
    ...over,
});
const spans = (r = rules(), cuts = [] as never[], c = clock()) =>
    restSpans(c, r, cuts).map((s) => [s.from, s.to]);

describe("planned rests", () => {
    it("begin and end by the clock on the wall, every day", () => {
        expect(spans().slice(0, 2)).toEqual([
            [at("12:30"), at("13:15")],
            [at("12:30", "2026-12-30"), at("13:15", "2026-12-30")],
        ]);
    });

    it("go past midnight, also when the game starts within one", () => {
        const night = rules({ rests: [{ from: "22:00", to: "08:00", zone }] });
        expect(spans(night)[0]).toEqual([
            at("22:00"),
            at("08:00", "2026-12-30"),
        ]);
        const early = clock({ hidingFrom: at("07:30") });
        expect(spans(night, [], early)[0]).toEqual([at("07:30"), at("08:00")]);
    });

    it("keep the time of day when summer time begins", () => {
        const c = clock({
            hidingFrom: Date.parse("2027-03-27T10:00:00+01:00"),
        });
        expect(spans(rules(), [], c).slice(0, 2)[1][0]).toBe(
            Date.parse("2027-03-28T12:30:00+02:00"),
        );
    });

    it("can be left out, ended early and made longer", () => {
        const id = at("12:30");
        const cut = (over: object) => [{ id, by: "", ...over }] as never[];
        const first = (over: object) => spans(rules(), cut(over))[0];
        expect(first({ at: at("12:20") })[0]).toBe(at("12:30", "2026-12-30"));
        expect(first({ at: at("12:50") })).toEqual([id, at("12:50")]);
        expect(first({ at: at("13:00"), to: at("13:30") })).toEqual([
            id,
            at("13:30"),
        ]);
    });

    it("leave rests of before as they were when changed in a round", () => {
        const now = at("15:00");
        const next = {
            ...rules(),
            ...changeRests(rules(), [], clock(), now),
        };
        expect(next.rests).toBeUndefined();
        expect(spans(next)).toEqual([[at("12:30"), at("13:15")]]);
        // Before a round nothing has to be remembered
        expect(changeRests(rules(), [], null, now).restsBefore).toBeUndefined();
    });

    it("ignores what is no rest", () => {
        expect(isRest({ from: "12:30", to: "12:30" })).toBe(false);
        expect(isRest({ from: "25:00", to: "12:30" })).toBe(false);
        expect(spans(rules({ rests: ["x"] as never }))).toEqual([]);
    });
});

describe("time in a rest", () => {
    const full = withRests(clock(), rules(), [])!;

    it("moves a deadline by the rest, and only once with a pause in it", () => {
        const asked = at("12:28");
        expect(after(asked, 5 * MIN, full.pauses)).toBe(at("13:18"));
        const both = [
            ...full.pauses,
            { from: at("12:29"), to: at("12:40") },
            { from: at("13:00"), to: at("13:20") },
        ];
        expect(after(asked, 5 * MIN, both)).toBe(at("13:24"));
        expect(overlap(both, at("12:00"), at("14:00"))).toBe(51 * MIN);
    });

    it("shows the time which is really left, standing still in the rest", () => {
        const end = after(at("12:28"), 5 * MIN, full.pauses);
        expect(timeLeft(end, at("12:29"), full)).toBe(4 * MIN);
        expect(timeLeft(end, at("12:45"), full)).toBe(3 * MIN);
        expect(timeLeft(end, at("13:16"), full)).toBe(2 * MIN);
    });

    it("keeps questions back until its known end", () => {
        const blocked = (now: number, c = full) =>
            blockedBy({ clock: c, asks: [], replies: [], hold: null }, now);
        expect(blocked(at("12:40"))).toMatchObject({
            why: "paused",
            rest: true,
            until: at("13:15"),
        });
        expect(blocked(at("13:16"))).toBeNull();
        const open = withRests(
            clock({ pauses: [{ from: at("12:35"), to: null, by: "Ann" }] }),
            rules(),
            [],
        )!;
        expect(blocked(at("12:40"), open)).not.toHaveProperty("until");
        expect(pauseAt(open, at("14:00"))?.by).toBe("Ann");
    });
});

describe("warnings", () => {
    const full = withRests(clock(), rules(), [])!;

    it("come 15, 5 and 1 min before the start, 5 and 1 before the end", () => {
        const said = new Set<string>();
        const told: [string, number][] = [];
        for (let now = at("12:00"); now < at("13:20"); now += 10_000) {
            for (const news of restNews(full, now)) {
                if (said.has(news.id)) continue;
                said.add(news.id);
                told.push([news.what, news.minutes]);
            }
        }
        expect(told).toEqual([
            ["start", 15],
            ["start", 5],
            ["start", 1],
            ["end", 5],
            ["end", 1],
        ]);
    });

    it("wait at the server once for both sides, and are called off", () => {
        const now = at("12:14");
        const me = { clientId: "a", now };
        const { next, send } = planRests({}, restDues(full, now), me);
        // The last ones are more than an hour ahead
        expect(Object.keys(next)).toHaveLength(3);
        expect(send).toHaveLength(6);
        expect(planRests(next, restDues(full, now), me).send).toEqual([]);
        const off = planRests(next, [], me).send;
        expect(off).toHaveLength(6);
        expect(off.every((x) => x.cancel)).toBe(true);
    });
});

describe("saved places", () => {
    const player = (time: number, lat: number) =>
        [
            {
                clientId: "s",
                name: "Sam",
                role: "seeker",
                seenAt: time,
                isMe: true,
                location: { lat, lng: 6, accuracy: 5, at: time },
            },
            {
                clientId: "h",
                name: "Hal",
                role: "hider",
                seenAt: time,
                isMe: false,
            },
        ] as Player[];

    it("are the last ones before the moment, never from after it", () => {
        let seen = follow([], player(at("12:20"), 49.1));
        seen = follow(seen, player(at("12:29"), 49.2));
        seen = follow(seen, player(at("12:50"), 49.9));
        expect(placeAt(seen, "s", at("12:30"), false)?.lat).toBe(49.2);
        // Hiders share nothing, so nothing of them is saved
        expect(seen.every((s) => s.clientId === "s")).toBe(true);
        expect(placeAt(seen, "s", at("12:47"), true)).toBeUndefined();
    });

    it("belong to the start and to the last rest", () => {
        const full = withRests(clock(), rules(), [])!;
        expect(momentsOf(full, at("11:00")).map((m) => m.what)).toEqual([
            "start",
        ]);
        expect(momentsOf(full, at("13:20"))[1]).toEqual({
            at: at("12:30"),
            what: "rest",
            until: at("13:15"),
        });
    });

    it("stay where they were at the start, also when somebody walks on", () => {
        const start = at("12:30");
        let seen = follow([], player(start - 40_000, 49.1));
        seen = follow(seen, player(start + 5_000, 49.2));
        expect(placeAt(seen, "s", start, true)?.lat).toBe(49.2);
        seen = follow(seen, player(start + 55_000, 49.3));
        expect(placeAt(seen, "s", start, true)?.lat).not.toBe(49.3);
        const rough = player(start, 49.5);
        rough[0].location!.accuracy = 800;
        expect(follow(seen, rough)).toBe(seen);
    });

    it("count as reached only close by, by a good and new location", () => {
        const now = at("12:30");
        const moment = { at: now, what: "start", until: null } as const;
        const saved = [
            {
                moment: now,
                clientId: "s",
                name: "Sam",
                lat: 49,
                lng: 6,
                at: now,
            },
        ];
        const there = (metres: number, accuracy = 10, age = 0) => {
            const list = player(now - age, 49 + metres / 111_195);
            list[0].location!.accuracy = accuracy;
            return placesNow(moment, saved, list, now)[0].there;
        };
        expect(there(25)).toBe(true);
        expect(there(80)).toBe(false);
        expect(there(25, 90)).toBe(false);
        expect(there(25, 10, 3 * 60_000)).toBe(false);
    });
});
