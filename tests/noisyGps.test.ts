/**
 * A hider who stays where they should be, indoors with a bad GPS: how often do
 * the warnings come up, and does "My GPS is wrong" end them?
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Leaflet itself needs a browser
vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));

import { hidingRadius, hidingRadiusUnits } from "@/lib/context";
import {
    closeReminder,
    reminder,
    zoneReminder,
} from "@/lib/game/hidingReminders";
import { records, writeRecords } from "@/lib/game/ledger";
import { hider, INITIAL_HIDER } from "@/lib/hider";
import {
    acceptSpot,
    awayFromSpot,
    awayFromZone,
    followGps,
    gpsIsWrong,
    gpsView,
    setStation,
    spotDoubt,
    startEndgame,
    startHiderController,
    takeFix,
    warnedOf,
    whereSeen,
} from "@/lib/hiderController";
import { room } from "@/lib/share/roomSession";

const MINUTE = 60_000;
/** Each test on another day, as an older record never replaces a newer one. */
let START = 1_800_000_000_000;
const RADIUS = 500;
const HOME = { lat: 49.6, lng: 6.1 };
const STATION = { id: "node/1", name: "Alpha", ...HOME };

/** The same noise each time. */
const dice = (seed: number) => () => {
    seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return seed / 4_294_967_296;
};
const bell = (roll: () => number) =>
    Math.sqrt(-2 * Math.log(roll() || 1e-9)) * Math.cos(6.2832 * roll());

interface Count {
    /** How often a pop-up came up anew. */
    popups: number;
    /** How often a warning in the line on top came up anew. */
    lines: number;
    flags: number;
}

/** `minutes` of fixes each 1 to 2 s around a place `m` north of the station. */
const sit = async (m: number, minutes: number, seed: number, spread = 30) => {
    const roll = dice(seed);
    const count: Count = { popups: 0, lines: 0, flags: 0 };
    let [north, east, jump] = [0, 0, 0];
    let [popup, line] = [false, false];
    const until = Date.now() + minutes * MINUTE;
    while (Date.now() < until) {
        await vi.advanceTimersByTimeAsync(1000 + roll() * 1000);
        // It drifts, and jumps for a moment
        north = north * 0.97 + bell(roll) * spread * 0.25;
        east = east * 0.97 + bell(roll) * spread * 0.25;
        jump = jump ? jump - 1 : roll() < 0.02 ? 3 : 0;
        const far = jump ? 180 : 0;
        takeFix(
            {
                lat: HOME.lat + (m + north + far) / 111_195,
                lng: HOME.lng + east / 72_000,
            },
            10 + roll() * 70,
        );
        const kind = reminder.get()?.kind;
        const shown = kind === "left-zone" || kind === "left-spot";
        const warned = awayFromZone.get() > 0 || awayFromSpot.get() > 0;
        if (shown && !popup) count.popups++;
        if (warned && !line) count.lines++;
        [popup, line] = [shown, warned];
    }
    count.flags = Object.keys(records.get()).filter((k) =>
        k.startsWith("q:flag-place"),
    ).length;
    return count;
};

const begin = (inRoom: boolean) => {
    room.set(
        inRoom
            ? ({
                  id: "r",
                  clientId: "me",
                  name: "Hal",
                  state: { records: {}, clockOffset: 0 },
              } as never)
            : null,
    );
    writeRecords(
        Object.fromEntries(Object.keys(records.get()).map((k) => [k, null])),
    );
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
        },
    });
    setStation(STATION);
};

let stops: (() => void)[];
beforeEach(() => {
    START += 24 * 60 * MINUTE;
    vi.useFakeTimers({ now: START });
    const quiet = { watchPosition: () => 1, clearWatch() {} };
    vi.stubGlobal("navigator", {
        geolocation: { ...quiet, getCurrentPosition() {} },
    });
    hidingRadius.set(RADIUS);
    hidingRadiusUnits.set("meters");
    whereSeen.set(null);
    gpsView.set({ state: "off", at: null, accuracy: null });
    hider.set({ ...INITIAL_HIDER, enabled: true });
    followGps.set(true);
    stops = [
        startHiderController({ debounceMs: 0 }),
        ...[reminder, zoneReminder, spotDoubt].map((store) =>
            store.listen(() => {}),
        ),
    ];
});
afterEach(async () => {
    stops.forEach((stop) => stop());
    await vi.advanceTimersByTimeAsync(15_000);
    writeRecords({ "q:game": null });
    room.set(null);
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const SEEDS = [1, 2, 3, 4, 5];

describe.each([
    ["in a room", true],
    ["alone", false],
])("%s", (_name, inRoom) => {
    it.each(["seeking", "endgame"])(
        "bothers nobody who sits still, %s",
        async (where) => {
            for (const seed of SEEDS) {
                hider.set({ ...INITIAL_HIDER, enabled: true });
                begin(inRoom);
                vi.setSystemTime(START + 45 * MINUTE + seed);
                let sounds = 0;
                const stop = warnedOf.listen(() => sounds++);
                if (where === "endgame") {
                    await sit(480, 0.5, seed + 50, 3);
                    startEndgame();
                    acceptSpot();
                }
                // It was 1 to 11 of each in 10 min
                const plain = await sit(480, 10, seed);
                expect(plain.popups).toBeLessThanOrEqual(
                    where === "endgame" ? 1 : 0,
                );
                expect(plain.lines).toBeLessThanOrEqual(3);
                expect(plain.flags).toBe(0);
                // Really far off, it is said once
                await sit(900, 1, seed, 5);
                expect(awayFromZone.get() + awayFromSpot.get()).toBeGreaterThan(
                    0,
                );
                expect(sounds).toBe(1);
                const told = await sit(900, 0.1, seed, 5);
                gpsIsWrong();
                expect(reminder.get()).toBeNull();
                const said = await sit(530, 10, seed + 100, 45);
                expect(said).toEqual({
                    popups: 0,
                    lines: 0,
                    flags: told.flags,
                });
                expect(sounds).toBe(1);
                stop();
                // The next one starts with a new day
                START += 24 * 60 * MINUTE;
            }
        },
    );

    it("comes up once around the end of the hiding time", async () => {
        for (const seed of SEEDS) {
            hider.set({ ...INITIAL_HIDER, enabled: true });
            begin(inRoom);
            vi.setSystemTime(START + 24 * MINUTE + seed);
            // Just outside, where GPS says now this and now that
            const kinds = new Map<object, string>();
            const stop = reminder.subscribe((due) => {
                if (due) kinds.set(due, due.kind);
            });
            await sit(560, 5, seed);
            closeReminder("zone");
            await sit(560, 5, seed + 1);
            gpsIsWrong();
            await sit(560, 10, seed + 2);
            stop();
            const seen = [...kinds.values()];
            expect(seen.filter((x) => x === "zone").length).toBeLessThan(2);
            expect(seen.filter((x) => x === "left-zone").length).toBeLessThan(
                2,
            );
            START += 24 * 60 * MINUTE;
        }
    });
});
