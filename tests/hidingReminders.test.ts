import { readFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Leaflet itself needs a browser
vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));

const list = vi.hoisted(() => ({ value: [] as unknown[] }));
vi.mock("@/maps/stations", async (original) => ({
    ...(await original<object>()),
    loadStations: async () => list.value,
}));

import { hidingRadius, hidingRadiusUnits } from "@/lib/context";
import { flags } from "@/lib/game/flags";
import {
    hideWarningAt,
    putOffStation,
    stationReminder,
    stepsFor,
} from "@/lib/game/hideDeadline";
import {
    closeReminder,
    confirmInZone,
    nearbyStations,
    reminder,
    zoneReminder,
} from "@/lib/game/hidingReminders";
import { gameClock, records, writeRecords } from "@/lib/game/ledger";
import type { GameClock } from "@/lib/game/model";
import { hider, INITIAL_HIDER, locationHidden } from "@/lib/hider";
import {
    acceptSpot,
    awayFromSpot,
    awayFromZone,
    awayWarning,
    correctSpot,
    declineLock,
    followAgain,
    followGps,
    followSeekers,
    gpsIsWrong,
    gpsNoteDue,
    gpsView,
    handMayBeNoted,
    lockAdvice,
    lockSpot,
    metres,
    NEAR_M,
    setSpot,
    setStation,
    spotDoubt,
    spotMode,
    spotState,
    startHiderController,
    stopFollowing,
    takeFix,
    watchesGps,
    whereSeen,
} from "@/lib/hiderController";
import { type Player, players } from "@/lib/share/gameRoom";
import { hideEndNotice, planHideEnd } from "@/lib/share/notify";
import { room } from "@/lib/share/roomSession";

const MINUTE = 60_000;
/** Each test on another day, as an older record never replaces a newer one. */
let START = 1_800_000_000_000;
const RADIUS = 500;
const HOME = { lat: 49.6, lng: 6.1 };
const station = { id: "node/1", name: "Alpha", ...HOME };
const north = (m: number) => ({ lat: 49.6 + m / 111_195, lng: 6.1 });
const now = () => Date.now();
const wait = (minutes: number) => vi.advanceTimersByTimeAsync(minutes * MINUTE);

const clock = (patch: Partial<GameClock> = {}) =>
    writeRecords({
        "q:game": {
            size: "small",
            hidingFrom: START,
            hidingMinutes: 30,
            plannedMinutes: 30,
            seekFrom: null,
            foundAt: null,
            pauses: [],
            team: "",
            hiders: [],
            ...patch,
        },
    });
const change = (patch: Partial<GameClock>) =>
    clock({ ...gameClock.get()!, ...patch });
const seekers = (...at: { m: number; age?: number }[]) =>
    players.set(
        at.map(({ m, age = 0 }, i) => ({
            clientId: `s${i}`,
            name: "Ann",
            role: "seeker",
            isMe: false,
            location: { ...north(m), accuracy: 5, at: now() - age },
        })) as unknown as Player[],
    );
const fix = (m: number, accuracy = 8) => takeFix(north(m), accuracy);
/** A fix each second around there. */
const see = async (m: number, seconds = 40, accuracy = 8) => {
    for (let i = 0; i < seconds; i++) {
        await wait(1 / 60);
        fix(m + 6 * Math.sin(i * 1.7), accuracy);
    }
};
const inside = () => followSeekers(["s0"], new Set(["s0"]));
const outside = () => followSeekers([], new Set(["s0"]));
const spotAt = () => metres(hider.get().spot!, HOME);

/** What the round notes hold of "My GPS is wrong". */
const notes = () => flags.get().filter((f) => f.id.startsWith("gps-"));

let stops: (() => void)[];
beforeEach(() => {
    START += 24 * 60 * MINUTE;
    vi.useFakeTimers({ now: START });
    // A phone with GPS, whose positions come from the tests
    const quiet = { watchPosition: () => 1, clearWatch() {} };
    vi.stubGlobal("navigator", {
        geolocation: { ...quiet, getCurrentPosition() {} },
    });
    room.set({
        id: "r",
        clientId: "me",
        name: "Hal",
        state: { records: {}, clockOffset: 0 },
    } as never);
    // Records of the round without a server
    writeRecords(
        Object.fromEntries(Object.keys(records.get()).map((k) => [k, null])),
    );
    locationHidden.set(false);
    hidingRadius.set(RADIUS);
    hidingRadiusUnits.set("meters");
    players.set([]);
    whereSeen.set(null);
    awayFromSpot.set(0);
    awayFromZone.set(0);
    gpsView.set({ state: "off", at: null, accuracy: null });
    hider.set({ ...INITIAL_HIDER, enabled: true });
    followGps.set(true);
    clock();
    stops = [
        startHiderController({ debounceMs: 0 }),
        reminder.listen(() => {}),
        zoneReminder.listen(() => {}),
        spotDoubt.listen(() => {}),
        nearbyStations.listen(() => {}),
    ];
});
afterEach(async () => {
    stops.forEach((stop) => stop());
    // One after the other, the stores end their timers once nobody looks
    await vi.advanceTimersByTimeAsync(15_000);
    room.set(null);
    writeRecords({ "q:game": null });
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("a station in time", () => {
    const stage = () => stationReminder.get()?.stage;

    it("goes from soon to a pop-up to a must, and stays", async () => {
        await wait(19);
        expect(stage()).toBeUndefined();
        await wait(1.02);
        expect(stage()).toBe("soon");
        expect(reminder.get()).toBeNull();
        await wait(5);
        expect(stage()).toBe("popup");
        expect(reminder.get()).toMatchObject({ kind: "station" });
        await wait(3);
        expect(stage()).toBe("must");
        await wait(20);
        expect(stationReminder.get()).toEqual({ stage: "must", left: 0 });
        setStation(station);
        expect(stage()).toBeUndefined();
        expect(reminder.get()?.kind).not.toBe("station");
    });

    it("can be put off once, but not the last 2 min", async () => {
        await wait(25.5);
        putOffStation();
        expect(stage()).toBe("soon");
        await wait(2.6);
        expect(stage()).toBe("must");
        putOffStation();
        expect(stage()).toBe("must");
    });

    it("goes by the clock: more time, a pause, a rest and an early start", async () => {
        await wait(26);
        expect(stage()).toBe("popup");
        change({ hidingMinutes: 40 });
        await wait(0.02);
        expect(stage()).toBeUndefined();
        await wait(9.5);
        expect(stage()).toBe("popup");
        change({ pauses: [{ from: now(), to: null }] });
        await wait(30);
        expect(stage()).toBeUndefined();
        change({ pauses: [{ from: now() - 30 * MINUTE, to: now() }] });
        await wait(0.02);
        expect(stage()).toBe("popup");
        const rest = { from: now(), to: now() + 45 * MINUTE };
        change({
            pauses: [
                ...gameClock.get()!.pauses,
                { ...rest, kind: "rest" as const },
            ],
        });
        await wait(1);
        expect(stage()).toBeUndefined();
        await wait(44.1);
        expect(stage()).toBe("popup");
        change({ seekFrom: now() });
        await wait(0.02);
        expect(stationReminder.get()).toEqual({ stage: "must", left: 0 });
    });

    it("has a new time after the Move card, shorter in proportion", async () => {
        setStation(station);
        await wait(60);
        change({
            pauses: [{ from: now(), to: now() + 10 * MINUTE, kind: "move" }],
        });
        hider.set({ ...hider.get(), station: null, spot: null });
        await wait(6);
        expect(stage()).toBeUndefined();
        await wait(1);
        expect(stage()).toBe("soon");
        await wait(1.5);
        expect(stage()).toBe("popup");
        await wait(1);
        expect(stage()).toBe("must");
        await wait(5);
        expect(stationReminder.get()).toEqual({ stage: "must", left: 0 });
        expect(stepsFor(60 * MINUTE)).toEqual(stepsFor(30 * MINUTE));
    });

    it("is for hiders in a room and a running round", async () => {
        await wait(29);
        hider.set({ ...hider.get(), enabled: false });
        expect(stage()).toBeUndefined();
        hider.set({ ...hider.get(), enabled: true });
        expect(stage()).toBe("must");
        change({ foundAt: now() });
        expect(stage()).toBeUndefined();
        change({ foundAt: null });
        room.set(null);
        expect(stage()).toBeUndefined();
    });

    it("names the three nearest, once GPS says where I am", async () => {
        const place = (name: string, m: number, stops?: number[]): object => ({
            type: "Feature",
            geometry: { type: "Point", coordinates: [6.1, north(m).lat] },
            properties: { id: name, name },
            stops: stops?.map((x) => place(name, x)),
        });
        list.value = [
            place("Far", 9000),
            place("Third", 900),
            // Counted from its nearest stop
            place("First", 700, [100, 1300]),
            place("Second", -300),
        ];
        const { loadNearby } = await import("@/lib/game/hidingReminders");
        loadNearby();
        await wait(0.01);
        expect(nearbyStations.get().state).toBe("no-place");
        fix(0);
        expect(
            nearbyStations
                .get()
                .stations.map((x) => [x.name, Math.round(x.metres)]),
        ).toEqual([
            ["First", 100],
            ["Second", 300],
            ["Third", 900],
        ]);
        // Without a station there is no spot to follow
        expect(hider.get().spot).toBeNull();
        setStation(station);
        expect(spotAt()).toBeLessThan(1);
        locationHidden.set(true);
        expect(nearbyStations.get().stations).toEqual([]);
    });
});

describe("in the zone at 0:00", () => {
    beforeEach(() => void setStation(station));

    it("tells how far outside, and hands over to the known countdown", async () => {
        await wait(24);
        await see(840);
        expect(zoneReminder.get()).toBeNull();
        await wait(0.4);
        await see(840);
        const first = reminder.get();
        expect(first).toMatchObject({ kind: "zone", state: "outside" });
        expect(Math.abs((first as any).metres - 340)).toBeLessThan(8);
        // The very same while it is open, whatever GPS says
        await see(700, 20);
        await see(100, 30);
        expect(reminder.get()).toBe(first);
        closeReminder("zone");
        // Once for this end of the time
        await see(840, 60);
        expect(zoneReminder.get()?.state).toBe("outside");
        expect(reminder.get()).toBeNull();
        expect(awayFromZone.get()).toBe(0);
        await wait(2);
        await see(620, 70);
        expect(zoneReminder.get()).toBeNull();
        expect(awayFromZone.get()).toBe(120);
        expect(reminder.get()).toEqual({ kind: "left-zone", metres: 120 });
        const flags = () =>
            Object.keys(records.get()).filter((k) => k.startsWith("q:flag-"));
        // From 0:00 on, not from when it was still allowed
        expect(awayWarning.get()?.dueAt).toBeGreaterThan(START + 33.9 * MINUTE);
        expect(flags()).toEqual([]);
        await see(620, 4 * 60);
        expect(flags()).toHaveLength(1);
        expect(JSON.stringify(records.get())).not.toMatch(/Alpha|49\.6/);
        // Answered, it does not come again
        closeReminder("left-zone");
        await see(100);
        await see(620);
        expect(awayFromZone.get()).toBeGreaterThan(0);
        expect(reminder.get()).toBeNull();
    });

    it("is a line only when somebody walks out later", async () => {
        await wait(26);
        await see(100);
        await wait(15);
        await see(100);
        await see(700);
        expect(awayFromZone.get()).toBeGreaterThan(0);
        expect(reminder.get()).toBeNull();
    });

    it("is quiet for those inside, also when GPS is gone later", async () => {
        await wait(26);
        await see(200, 20);
        expect(zoneReminder.get()).toBeNull();
        await wait(20);
        expect(zoneReminder.get()).toBeNull();
    });

    it("asks without GPS, once", async () => {
        await wait(25.5);
        expect(zoneReminder.get()?.state).toBe("ask");
        const first = reminder.get();
        await wait(6);
        expect(reminder.get()).toBe(first);
        closeReminder("zone");
        await wait(6);
        expect(reminder.get()).toBeNull();
        hider.set({ ...hider.get(), warned: {} });
        expect(reminder.get()?.kind).toBe("zone");
        confirmInZone();
        expect(zoneReminder.get()).toBeNull();
        expect(reminder.get()).toBeNull();
    });

    it("is silent for good once GPS is said to be wrong", async () => {
        await wait(29.5);
        await see(700);
        expect(reminder.get()?.kind).toBe("left-zone");
        gpsIsWrong();
        for (const m of [710, 900, 3000, 560, 400, 800]) await see(m, 60);
        expect(reminder.get()).toBeNull();
        expect(awayFromZone.get()).toBe(0);
        expect(awayWarning.get()).toBeNull();
        expect(spotMode.get()).toBe("ignored");
        // Said again without a warning, it is no news
        gpsIsWrong();
        expect(notes()).toHaveLength(1);
        // Until it agreed for a while, not only for a moment
        await see(100, 4 * 60);
        expect(spotMode.get()).toBe("ignored");
        await see(900, 10);
        await see(100, 4 * 60);
        expect(spotMode.get()).toBe("ignored");
        await see(100, 90);
        expect(spotMode.get()).toBe("follows");
        await see(700);
        expect(awayFromZone.get()).toBeGreaterThan(0);
    });

    it("keeps the last spot in the zone when GPS is wrong", async () => {
        await wait(31);
        await see(100);
        await see(900);
        expect(spotAt()).toBeGreaterThan(800);
        gpsIsWrong();
        expect(spotAt()).toBeLessThan(120);
    });

    it("does not take a spot planned by hand for being there", async () => {
        await wait(26);
        fix(2000);
        setSpot(HOME.lat, HOME.lng);
        await see(2000);
        expect(zoneReminder.get()?.state).toBe("outside");
    });
});

describe("a spot set by hand while GPS shows another place", () => {
    const hand = () =>
        flags
            .get()
            .filter((f) => f.id.startsWith("hand-"))
            .map(({ title, at, by, ...rest }) => [title, at, by, rest.detail]);
    const here = (m: number) => setSpot(north(m).lat, north(m).lng);
    beforeEach(() => void setStation(station));

    it("goes into the notes once, with nothing but the time", async () => {
        await wait(40);
        fix(0);
        expect(handMayBeNoted.get()).toBe(true);
        here(300);
        const line = [
            "The hiders set their spot by hand, GPS showed another place",
            now(),
            "",
            undefined,
        ];
        expect(hand()).toEqual([line]);
        expect(JSON.stringify(records.get())).not.toMatch(/Alpha|49\.6|300/);
        // Small corrections, and GPS which wavers
        await wait(0.1);
        here(320);
        fix(20);
        here(290);
        expect(handMayBeNoted.get()).toBe(false);
        expect(hand()).toHaveLength(1);
        // GPS found back, and is wrong again
        await wait(1);
        fix(290);
        fix(292);
        expect(handMayBeNoted.get()).toBe(true);
        here(20);
        expect(hand()).toHaveLength(2);
    });

    it("not during the hiding time, near GPS, or without a good one", async () => {
        await wait(20);
        fix(0);
        here(300);
        expect(handMayBeNoted.get()).toBe(false);
        expect(hand()).toEqual([]);
        // It was no news then, but is now
        await wait(20);
        fix(0, 45);
        here(70);
        expect(hand()).toEqual([]);
        fix(0, 90);
        here(400);
        expect(handMayBeNoted.get()).toBe(false);
        await wait(2);
        here(300);
        expect(hand()).toEqual([]);
        fix(0);
        await wait(2);
        here(200);
        expect(hand()).toEqual([]);
        fix(0);
        expect(here(200)).toBe(true);
        expect(hand()).toHaveLength(1);
    });

    it("not while the Move card gives time to hide, nor from GPS", async () => {
        await wait(40);
        change({
            pauses: [{ from: now(), to: now() + 10 * MINUTE, kind: "move" }],
        });
        fix(0);
        here(300);
        expect(hand()).toEqual([]);
        await wait(11);
        fix(0);
        setSpot(north(200).lat, north(200).lng, 8);
        expect(hand()).toEqual([]);
        change({ foundAt: now() });
        here(300);
        expect(hand()).toEqual([]);
    });

    it("ends a warning too, never together with the note that GPS is wrong", async () => {
        await wait(40);
        await see(700);
        expect(awayFromZone.get()).toBeGreaterThan(0);
        here(100);
        expect(hand()).toHaveLength(1);
        expect(awayFromZone.get()).toBe(0);
        await see(700, 60);
        expect(awayFromZone.get()).toBe(0);
        expect(gpsNoteDue.get()).toBe(false);
        gpsIsWrong();
        expect(notes()).toEqual([]);
    });
});

describe("seekers come near", () => {
    beforeEach(async () => {
        setStation(station);
        await wait(40);
        fix(0);
        seekers({ m: 9000 });
    });
    const near = () => !!lockAdvice.get();

    it("recommends the lock once for each approach", async () => {
        expect(near()).toBe(false);
        seekers({ m: RADIUS + NEAR_M - 20 }, { m: 9000 });
        expect(lockAdvice.get()).toEqual({ metres: 480 });
        // A little back and forth is the same approach
        seekers({ m: RADIUS + NEAR_M + 100 });
        expect(near()).toBe(true);
        declineLock();
        expect(near()).toBe(false);
        seekers({ m: RADIUS + 100 });
        expect(near()).toBe(false);
        seekers({ m: 5000 });
        seekers({ m: RADIUS + 100 });
        expect(near()).toBe(true);
        lockSpot();
        expect(near()).toBe(false);
        followAgain();
        expect(near()).toBe(false);
    });

    it("not from old locations, which do not count as gone either", async () => {
        seekers({ m: RADIUS + 100, age: 6 * MINUTE });
        expect(near()).toBe(false);
        seekers({ m: RADIUS + 100 });
        declineLock();
        seekers({ m: 9000, age: 6 * MINUTE });
        seekers({ m: RADIUS + 100 });
        expect(near()).toBe(false);
    });

    it("not while locked, during the hiding time or the endgame", async () => {
        lockSpot();
        seekers({ m: RADIUS + 100 });
        expect(near()).toBe(false);
        followAgain();
        expect(near()).toBe(true);
        change({ hidingMinutes: 90 });
        expect(near()).toBe(false);
        change({ hidingMinutes: 30 });
        expect(near()).toBe(true);
        seekers({ m: RADIUS - 100 });
        expect(near()).toBe(false);
    });
});

describe("the endgame locks the spot", () => {
    beforeEach(async () => {
        setStation(station);
        await wait(40);
    });

    it("at the mean of the last positions, and lets go afterwards", async () => {
        await see(100, 60);
        fix(112, 40);
        inside();
        expect(spotState.get()).toBe("locked");
        expect(spotMode.get()).toBe("endgame");
        expect(Math.abs(spotAt() - 100)).toBeLessThan(3);
        expect(reminder.get()).toEqual({ kind: "spot-locked" });
        // Nothing but the seekers frees it
        followAgain();
        expect(spotMode.get()).toBe("endgame");
        expect(watchesGps.get()).toBe(true);
        acceptSpot();
        expect(reminder.get()).toBeNull();
        expect(correctSpot()).toBe(false);
        // Measured from the locked spot
        await see(160);
        const first = reminder.get();
        expect(first?.kind).toBe("left-spot");
        await see(200, 30);
        await see(100, 40);
        expect(reminder.get()).toBe(first);
        closeReminder("left-spot");
        await see(160);
        expect(awayFromSpot.get()).toBeGreaterThan(0);
        expect(reminder.get()).toBeNull();
        gpsIsWrong();
        expect(awayFromSpot.get()).toBe(0);
        // Nothing of the endgame, a place or a distance
        expect(notes()).toEqual([
            {
                id: `gps-${now()}`,
                side: "hiders",
                by: "",
                at: now(),
                title: "The hiders said their GPS was wrong",
            },
        ]);
        await see(400, 60);
        expect(awayFromSpot.get()).toBe(0);
        followAgain();
        outside();
        expect(spotMode.get()).toBe("follows");
        await wait(1);
        fix(180);
        expect(spotAt()).toBeGreaterThan(170);
    });

    it("keeps a lock or the player's own off afterwards", async () => {
        await see(100, 20);
        lockSpot();
        inside();
        expect(spotMode.get()).toBe("endgame");
        outside();
        expect(spotMode.get()).toBe("lock");
        stopFollowing();
        followAgain();
        stopFollowing();
        inside();
        outside();
        expect(spotMode.get()).toBe("off");
    });

    it("can be corrected until it is accepted", async () => {
        await see(100, 20);
        inside();
        expect(correctSpot()).toBe(true);
        expect(reminder.get()).toEqual({ kind: "spot-doubt", why: "correct" });
        expect(setSpot(north(160).lat, north(160).lng)).toBe(true);
        expect(reminder.get()).toBeNull();
        expect(spotState.get()).toBe("locked");
        // GPS is off by 60 m there, which is no reason to warn
        await see(100, 60);
        expect(awayFromSpot.get()).toBe(0);
    });

    it("asks when GPS is poor, and locks once it is not", async () => {
        await see(100, 5);
        await see(100, 40, 400);
        inside();
        await wait(0.5);
        expect(spotDoubt.get()).toBe("poor");
        expect(reminder.get()).toEqual({ kind: "spot-doubt", why: "poor" });
        await see(100, 3);
        expect(spotState.get()).toBe("locked");
        expect(reminder.get()).toEqual({ kind: "spot-locked" });
    });

    it("asks when the hider had left the locked spot", async () => {
        await see(100, 20);
        lockSpot();
        await see(300, 40);
        inside();
        expect(spotDoubt.get()).toBe("away");
        expect(reminder.get()).toEqual({ kind: "spot-doubt", why: "away" });
        closeReminder("spot-doubt");
        expect(reminder.get()).toBeNull();
        expect(spotDoubt.get()).toBe("away");
    });

    it("waits a little for GPS before it asks", async () => {
        inside();
        expect(spotDoubt.get()).toBe(null);
        await wait(0.5);
        expect(spotDoubt.get()).toBe("none");
    });

    it("shows nothing while the location is hidden", async () => {
        await see(100, 20);
        inside();
        locationHidden.set(true);
        expect(reminder.get()).toBeNull();
    });
});

describe("the push before the end", () => {
    let me = { clientId: "me-1", now: 0 };
    beforeEach(() => void (me = { ...me, now: START }));

    it("is left for this phone alone, and says nothing else", async () => {
        const first = hideWarningAt(gameClock.get(), START)!;
        expect(first).toEqual({ at: START + 25 * MINUTE, minutes: 5 });
        const { next, send } = planHideEnd({}, first.at, me);
        expect(send).toEqual([
            {
                to: "hider",
                from: "hide-me-1",
                id: "hide-me-1",
                only: "me-1",
                at: first.at,
            },
        ]);
        expect(planHideEnd(next, first.at, me).send).toEqual([]);
        // The same with a station, so that nothing can be told from it
        setStation(station);
        expect(hideWarningAt(gameClock.get(), START)).toEqual(first);
        // More time puts it off, a pause calls it off
        expect(planHideEnd(next, first.at + 1, me).send).toHaveLength(1);
        change({ pauses: [{ from: START, to: null }] });
        expect(hideWarningAt(gameClock.get(), START)).toBeNull();
        expect(planHideEnd(next, null, me).send).toMatchObject([
            { cancel: true, only: "me-1" },
        ]);
    });

    it("has the same words from the service worker", () => {
        const source = readFileSync("public/push-sw.js", "utf-8");
        const { newsFrom, kindFor } = new Function(
            "self",
            `${source}\nreturn { newsFrom, kindFor };`,
        )({ addEventListener() {} });
        const say = (at: number, station: boolean, role = "hider") =>
            newsFrom(
                { "q:game": { value: gameClock.get(), clientId: "them" } },
                { role, clientId: "me", told: [], station },
                at,
            ).filter((x: { tag: string }) => x.tag.includes("-hide-"));
        for (const has of [true, false]) {
            for (const pauses of [
                [],
                [
                    {
                        from: START + 60 * MINUTE,
                        to: START + 70 * MINUTE,
                        kind: "move" as const,
                    },
                ],
            ]) {
                change({ pauses });
                const from = pauses.length ? START + 61 * MINUTE : START;
                const due = hideWarningAt(gameClock.get(), from)!;
                const [said] = say(due.at + 2000, has);
                expect(said).toMatchObject({
                    title: hideEndNotice(has, due.minutes, due.at).title,
                    body: hideEndNotice(has, due.minutes, due.at).body,
                    tag: hideEndNotice(has, due.minutes, due.at).tag,
                });
                expect(kindFor(said.tag)).toBe("warning");
                expect(say(due.at, has, "seeker")).toEqual([]);
                // Another end since then
                expect(say(due.at - 2 * MINUTE, has)).toEqual([]);
            }
        }
    });
});
