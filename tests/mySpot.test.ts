import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Leaflet itself needs a browser
vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));

import { writeRecords } from "@/lib/game/ledger";
import { hider, INITIAL_HIDER } from "@/lib/hider";
import {
    awayFromZone,
    followAgain,
    followGps,
    gpsError,
    gpsIsWrong,
    gpsView,
    lockAdvice,
    lockSpot,
    metres,
    setHiderEnabled,
    setSpot,
    setStation,
    spotAway,
    spotFromGps,
    type SpotMode,
    spotMode,
    spotState,
    startEndgame,
    startHiderController,
    stopEndgame,
    stopFollowing,
    unlockSpot,
    watchesGps,
} from "@/lib/hiderController";
import { spotLine } from "@/lib/spotGps";

const MINUTE = 60_000;
const START = 1_800_000_000_000;
const HOME = { lat: 49.6, lng: 6.1 };
const station = { id: "node/1", name: "Alpha", ...HOME };
const north = (m: number) => ({ lat: 49.6 + m / 111_195, lng: 6.1 });

/** A phone: `here` is where it is; a watch only speaks when it is told to. */
const phone = {
    here: { ...HOME, accuracy: 8 },
    watches: new Map<number, [PositionCallback, PositionErrorCallback]>(),
    started: 0,
    asked: 0,
    fail: 0,
    permission: "granted",
};
const page = Object.assign(new EventTarget(), {
    hidden: false,
});

const position = () =>
    ({
        coords: {
            latitude: phone.here.lat,
            longitude: phone.here.lng,
            accuracy: phone.here.accuracy,
        },
        timestamp: Date.now(),
    }) as GeolocationPosition;
const push = () => phone.watches.forEach(([ok]) => ok(position()));
const refuse = (code: number) =>
    phone.watches.forEach(([, no]) => no({ code } as never));
/** Moves the phone and lets the watch tell of it. */
const go = (m: number, accuracy = 8) => {
    phone.here = { ...north(m), accuracy };
    push();
};
/** Seconds of a watch which speaks every second. */
const stay = async (seconds: number, noise = 0) => {
    const base = phone.here;
    for (let i = 0; i < seconds; i++) {
        const off = (noise * Math.sin(i * 1.7)) / 111_195;
        phone.here = { ...base, lat: base.lat + off };
        await vi.advanceTimersByTimeAsync(1000);
        push();
    }
    phone.here = base;
};
const background = (hidden: boolean) => {
    page.hidden = hidden;
    // Phones drop the watch then
    if (hidden) phone.watches.clear();
    page.dispatchEvent(new Event("visibilitychange"));
};
const spot = () => hider.get().spot!;
/** Metres between the spot and `north(m)`. */
const off = (m: number) => metres(spot(), north(m));

const clock = (foundAt: number | null = null) =>
    writeRecords({
        "q:game": {
            size: "small",
            hidingFrom: Date.now() - 60 * MINUTE,
            hidingMinutes: 30,
            plannedMinutes: 30,
            seekFrom: null,
            foundAt,
            pauses: [],
            team: "",
            hiders: [],
        },
    });

let stop: () => void;
beforeEach(async () => {
    vi.useFakeTimers({ now: START });
    Object.assign(phone, {
        here: { ...HOME, accuracy: 8 },
        started: 0,
        asked: 0,
        fail: 0,
        permission: "granted",
    });
    phone.watches.clear();
    page.hidden = false;
    vi.stubGlobal("document", page);
    vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
    vi.stubGlobal("navigator", {
        permissions: {
            query: async () => ({ state: phone.permission }),
        },
        geolocation: {
            watchPosition: (
                ok: PositionCallback,
                no: PositionErrorCallback,
            ) => {
                phone.watches.set(++phone.started, [ok, no]);
                return phone.started;
            },
            clearWatch: (id: number) => phone.watches.delete(id),
            getCurrentPosition: (
                ok: PositionCallback,
                no: PositionErrorCallback,
            ) => {
                phone.asked++;
                setTimeout(
                    () =>
                        phone.fail
                            ? no({ code: phone.fail } as never)
                            : ok(position()),
                    50,
                );
            },
        },
    });
    writeRecords({ "q:game": null });
    hider.set({
        ...INITIAL_HIDER,
        enabled: true,
        station,
        spot: { ...HOME, updatedAt: START },
    });
    followGps.set(true);
    stop = startHiderController({ debounceMs: 0 });
    await vi.advanceTimersByTimeAsync(10);
});
afterEach(() => {
    stop();
    followGps.set(false);
    writeRecords({ "q:game": null });
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe("following GPS", () => {
    it("moves the spot with every step", async () => {
        for (const m of [20, 60, 100, 140]) {
            await vi.advanceTimersByTimeAsync(20_000);
            go(m);
            expect(off(m)).toBeLessThan(1);
        }
    });

    it("comes back at once after the background, on a new watch", async () => {
        go(0);
        background(true);
        phone.here = { ...north(300), accuracy: 8 };
        await vi.advanceTimersByTimeAsync(2000);
        expect(off(0)).toBeLessThan(1);
        background(false);
        await vi.advanceTimersByTimeAsync(100);
        expect(off(300)).toBeLessThan(1);
        expect(phone.watches.size).toBe(1);
    });

    it("asks a quiet phone, and starts a dead watch again", async () => {
        go(0);
        phone.watches.clear();
        phone.here = { ...north(200), accuracy: 8 };
        await vi.advanceTimersByTimeAsync(21_000);
        expect(off(200)).toBeLessThan(1);
        phone.fail = 3;
        await vi.advanceTimersByTimeAsync(MINUTE);
        expect(gpsView.get().state).toBe("lost");
        expect(phone.watches.size).toBe(1);
        // The watch alone brings it back
        go(210);
        expect(gpsView.get().state).toBe("good");
        expect(gpsError.get()).toBeNull();
    });

    it("stays on after one tap on my location, not after another place", async () => {
        phone.here = { ...north(80), accuracy: 8 };
        await vi.advanceTimersByTimeAsync(4000);
        void spotFromGps();
        await vi.advanceTimersByTimeAsync(100);
        expect(off(80)).toBeLessThan(1);
        expect(followGps.get()).toBe(true);
        // "My spot is still right"
        setSpot(spot().lat, spot().lng);
        expect(followGps.get()).toBe(true);
        expect(spotMode.get()).toBe("follows");
        setSpot(north(200).lat, north(200).lng);
        expect(spotMode.get()).toBe("hand");
    });

    it("does nothing for a seeker", () => {
        expect(phone.watches.size).toBe(1);
        hider.set({ ...hider.get(), enabled: false });
        expect(phone.watches.size).toBe(0);
    });

    it("is on by itself, but only with a station to hide at", async () => {
        vi.resetModules();
        const { followGps: fresh } = await import("@/lib/hiderController");
        expect(fresh.get()).toBe(true);

        hider.set({ ...INITIAL_HIDER, enabled: true });
        expect(watchesGps.get()).toBe(false);
        expect(phone.watches.size).toBe(0);
        setStation(station);
        expect(phone.watches.size).toBe(1);
        // Over: nothing to follow any more
        clock(Date.now());
        expect(phone.watches.size).toBe(0);
    });

    it("pauses for a spot set by hand until the next place", () => {
        setSpot(north(200).lat, north(200).lng);
        expect(spotMode.get()).toBe("hand");
        setStation({ ...station, id: "node/2" });
        expect(spotMode.get()).toBe("follows");
    });

    it("stays off once the player switched it off", () => {
        stopFollowing();
        setHiderEnabled(false);
        setHiderEnabled(true);
        setStation({ ...station, id: "node/2" });
        hider.set({ ...INITIAL_HIDER, enabled: true, station });
        expect(spotMode.get()).toBe("off");
        expect(followGps.get()).toBe(false);
        expect(phone.watches.size).toBe(0);
    });

    it("keeps the wish to follow while blocked, without asking again", async () => {
        phone.permission = "denied";
        refuse(1);
        expect(gpsView.get().state).toBe("blocked");
        expect(followGps.get()).toBe(true);
        const asked = phone.started + phone.asked;
        background(true);
        background(false);
        await vi.advanceTimersByTimeAsync(MINUTE);
        expect(phone.started + phone.asked).toBe(asked);
        phone.permission = "granted";
        background(true);
        phone.here = { ...north(90), accuracy: 8 };
        background(false);
        await vi.advanceTimersByTimeAsync(100);
        expect(off(90)).toBeLessThan(1);
    });
});

describe("bad positions", () => {
    it("a rough one does not move the spot", async () => {
        await stay(5);
        go(2000, 2500);
        expect(off(0)).toBeLessThan(1);
        expect(gpsView.get()).toMatchObject({ state: "poor", accuracy: 2500 });
        expect(await tap(2000, 2500)).toMatch(/your spot is kept/);
        expect(off(0)).toBeLessThan(1);
    });

    it("a rough one is better than none, until a better one", async () => {
        hider.set({ ...hider.get(), spot: null });
        go(100, 3000);
        expect(hider.get().spot).toBeNull();
        go(100, 400);
        expect(off(100)).toBeLessThan(1);
        go(150, 600);
        expect(off(100)).toBeLessThan(1);
        go(30, 10);
        expect(off(30)).toBeLessThan(1);
    });

    it("a jump is ignored, a real way is taken", async () => {
        await stay(3);
        go(5000);
        expect(off(0)).toBeLessThan(1);
        await vi.advanceTimersByTimeAsync(500);
        go(0);
        expect(off(0)).toBeLessThan(1);
        // Out of a tunnel: the same again and again
        phone.here = { ...north(6000), accuracy: 8 };
        push();
        await vi.advanceTimersByTimeAsync(5000);
        expect(off(6000)).toBeLessThan(1);
    });
});

const tap = async (m: number, accuracy: number) => {
    phone.here = { ...north(m), accuracy };
    await vi.advanceTimersByTimeAsync(3000);
    const result = spotFromGps();
    await vi.advanceTimersByTimeAsync(100);
    return result;
};

/**
 * All states of the spot and all ways between them. Whatever is not in a line
 * leaves the state as it is.
 */
const WAYS = {
    hand: () => void setSpot(north(60).lat, north(60).lng),
    confirm: () => void setSpot(spot().lat, spot().lng),
    gps: () => tap(0, 8),
    off: stopFollowing,
    follow: followAgain,
    wrong: gpsIsWrong,
    lock: lockSpot,
    unlock: unlockSpot,
    station: () => void setStation({ ...station, id: `node/${Date.now()}` }),
    endgame: startEndgame,
    over: stopEndgame,
};
type Way = keyof typeof WAYS;
const TABLE: Record<
    Exclude<SpotMode, "endgame">,
    { reach: Way[]; next: Partial<Record<Way, SpotMode>> }
> = {
    follows: {
        reach: [],
        next: { hand: "hand", off: "off", wrong: "ignored", lock: "lock" },
    },
    hand: {
        reach: ["hand"],
        next: {
            gps: "follows",
            follow: "follows",
            lock: "lock",
            station: "follows",
        },
    },
    off: {
        reach: ["off"],
        next: {
            hand: "hand",
            follow: "follows",
            wrong: "ignored",
            lock: "lock",
        },
    },
    ignored: {
        reach: ["wrong"],
        next: {
            hand: "hand",
            gps: "follows",
            follow: "follows",
            lock: "lock",
            station: "follows",
        },
    },
    lock: {
        reach: ["lock"],
        next: { unlock: "follows", follow: "follows", station: "follows" },
    },
};

describe("the states of the spot", () => {
    beforeEach(async () => {
        await stay(10);
    });
    for (const [mode, { reach, next }] of Object.entries(TABLE)) {
        for (const way of Object.keys(WAYS) as Way[]) {
            const to = way === "endgame" ? "endgame" : (next[way] ?? mode);
            it(`${mode}: ${way} leads to ${to}`, async () => {
                // In a station's zone before the seekers start, nothing holds
                if (way === "endgame") clock();
                for (const step of reach) await WAYS[step]();
                expect(spotMode.get()).toBe(mode);
                await WAYS[way]();
                expect(spotMode.get()).toBe(to);
                if (way !== "endgame") return;
                // GPS buttons work, but the spot stays until it is over
                await WAYS.gps();
                expect(spotMode.get()).toBe("endgame");
                stopEndgame();
                const after = next.gps ?? mode;
                expect(spotMode.get()).toBe(after);
                followAgain();
                expect(spotMode.get()).toBe("follows");
            });
        }
    }

    it("only `follows` lets GPS move it", async () => {
        for (const [mode, { reach }] of Object.entries(TABLE)) {
            followAgain();
            for (const step of reach) await WAYS[step]();
            const before = spot();
            for (let m = 0; m < 200; m += 10) {
                await vi.advanceTimersByTimeAsync(1000);
                go(m);
            }
            const moved = metres(spot(), before) > 100;
            expect([mode, moved]).toEqual([mode, mode === "follows"]);
        }
    });

    it("a lock gives back what was before it", async () => {
        for (const [mode, { reach }] of Object.entries(TABLE)) {
            if (mode === "lock") continue;
            followAgain();
            for (const step of reach) await WAYS[step]();
            const before = spot();
            lockSpot();
            expect(spotMode.get()).toBe("lock");
            expect(setSpot(north(90).lat, north(90).lng)).toBe(false);
            expect(metres(spot(), before)).toBeLessThan(3);
            unlockSpot();
            expect(spotMode.get()).toBe(mode);
        }
    });

    it("nothing locks by itself, however long the hider stays", async () => {
        await stay(4 * 60, 12);
        expect(lockAdvice.get()).toBeNull();
        clock();
        await stay(16 * 60, 12);
        // Only the button lights up
        expect(lockAdvice.get()).toEqual({});
        expect(spotMode.get()).toBe("follows");
    });

    it("a lock takes a mean, and says when it is far away", async () => {
        await stay(60, 10);
        go(9, 40);
        lockSpot();
        expect(off(0)).toBeLessThan(3);
        await stay(120, 25);
        // Seen there, so it is not an old one when the endgame starts
        expect(Date.now() - spot().updatedAt).toBeLessThan(15_000);
        expect(spotAway.get()).toBe(0);
        go(80);
        await stay(5);
        expect(spotAway.get()).toBe(0);
        await stay(40);
        expect(spotAway.get()).toBe(80);
        expect(off(0)).toBeLessThan(3);
        followAgain();
        expect(spotAway.get()).toBe(0);
        expect(off(80)).toBeLessThan(1);
    });

    it("comes from an older version without a lock", async () => {
        stop();
        followGps.set(false);
        hider.set({ ...hider.get() });
        stop = startHiderController({ debounceMs: 0 });
        expect(spotMode.get()).toBe("off");
        followAgain();
        expect(spotMode.get()).toBe("follows");
    });
});

describe("the endgame without a room", () => {
    it("keeps the spot, which the hider can always correct", async () => {
        clock();
        await stay(10);
        startEndgame();
        expect(spotMode.get()).toBe("endgame");
        expect(spotState.get()).toBe("free");
        go(200);
        await stay(5);
        expect(off(0)).toBeLessThan(1);
        expect(setSpot(north(90).lat, north(90).lng)).toBe(true);
        expect(hider.get().spotFixed).toMatchObject(north(90));
        expect(setStation({ ...station, id: "node/2" })).toBe(true);
    });

    it("asks where the hider is if they had left a held spot", async () => {
        clock();
        await stay(10);
        lockSpot();
        go(120);
        await stay(60);
        startEndgame();
        expect(hider.get().spotFixed).toBeUndefined();
        stopEndgame();
    });

    it("still warns by the real position when the zone is left", async () => {
        clock();
        await stay(10);
        lockSpot();
        go(5000);
        await stay(150);
        expect(awayFromZone.get()).toBeGreaterThan(1000);
        expect(off(0)).toBeLessThan(1);
    });
});

it("says how true the spot is", () => {
    const say = (state: any, at: number | null, accuracy = 8, follow = true) =>
        spotLine(
            { updatedAt: START - 3 * MINUTE },
            { state, at, accuracy },
            follow,
            START,
            (m) => `${m} m`,
        );
    expect(say("good", START - 5000)).toBe("Follows GPS, within 8 m");
    expect(say("good", START - 3 * MINUTE)).toBe(
        "Last seen 3 min ago, looking for GPS",
    );
    expect(say("poor", START, 300)).toBe(
        "GPS is poor, within 300 m. Last seen 3 min ago",
    );
    expect(say("blocked", null)).toBe(
        "Location is blocked. Last seen 3 min ago",
    );
    expect(say("off", null, 8, false)).toBe("Set 3 min ago");
});
