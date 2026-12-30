import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Leaflet itself needs a browser
vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));

import { writeRecords } from "@/lib/game/ledger";
import { hider, INITIAL_HIDER } from "@/lib/hider";
import {
    awayFromZone,
    declineLock,
    followGps,
    gpsError,
    gpsView,
    lockedAway,
    lockOffer,
    lockSpot,
    metres,
    setHiderEnabled,
    setSpot,
    setStation,
    spotFromGps,
    spotState,
    startEndgame,
    startHiderController,
    stopEndgame,
    unlockSpot,
    watchesGps,
} from "@/lib/hiderController";
import { roundCount } from "@/lib/share/gameEvents";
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
        setSpot(north(200).lat, north(200).lng);
        expect(followGps.get()).toBe(false);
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
        expect(followGps.get()).toBe(false);
        setStation({ ...station, id: "node/2" });
        expect(followGps.get()).toBe(true);
    });

    it("stays off once the player switched it off", () => {
        followGps.set(false);
        setHiderEnabled(false);
        setHiderEnabled(true);
        setStation({ ...station, id: "node/2" });
        roundCount.set(roundCount.get() + 1);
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

describe("the lock", () => {
    it("is offered after five minutes, once for each place", async () => {
        await stay(290, 12);
        expect(lockOffer.get()).toBe(false);
        await stay(15, 12);
        expect(lockOffer.get()).toBe(true);
        declineLock();
        await stay(6 * 60, 12);
        expect(lockOffer.get()).toBe(false);
        go(100);
        await stay(6 * 60, 12);
        expect(lockOffer.get()).toBe(true);
        // Walking on takes it back
        go(180);
        await stay(5);
        expect(lockOffer.get()).toBe(false);
    });

    it("is not offered on a slow walk", async () => {
        for (let m = 0; m < 500; m++) {
            await vi.advanceTimersByTimeAsync(1000);
            go(m);
            expect(lockOffer.get()).toBe(false);
        }
    });

    it("takes a mean, and jitter no longer moves it", async () => {
        await stay(60, 10);
        go(9, 40);
        lockSpot();
        expect(spot().locked).toBe(true);
        expect(off(0)).toBeLessThan(3);
        const locked = spot();
        await stay(120, 25);
        expect(spot()).toMatchObject({ lat: locked.lat, lng: locked.lng });
        // Seen there, so it is not an old one when the endgame starts
        expect(Date.now() - spot().updatedAt).toBeLessThan(15_000);
        expect(lockedAway.get()).toBe(0);
    });

    it("tells of leaving after a while, and never moves by itself", async () => {
        await stay(10);
        lockSpot();
        go(80);
        await stay(10);
        expect(lockedAway.get()).toBe(0);
        await stay(25);
        expect(lockedAway.get()).toBe(80);
        expect(off(0)).toBeLessThan(1);
        go(5);
        expect(lockedAway.get()).toBe(0);
        go(80);
        await stay(40);
        unlockSpot();
        expect(lockedAway.get()).toBe(0);
        expect(off(80)).toBeLessThan(1);
        go(120);
        expect(off(120)).toBeLessThan(1);
    });

    it("is the same as not following GPS", async () => {
        const same = () => expect(!!spot().locked).toBe(!followGps.get());
        await stay(10);
        lockSpot();
        expect(followGps.get()).toBe(false);
        same();
        setSpot(north(60).lat, north(60).lng);
        expect(spot().locked).toBe(true);
        // GPS moves a locked one only when asked, and it stays locked
        await tap(90, 8);
        expect(off(90)).toBeLessThan(1);
        expect(spot().locked).toBe(true);
        unlockSpot();
        expect(followGps.get()).toBe(true);
        same();
        // By hand it locks at once
        setSpot(north(120).lat, north(120).lng);
        same();
        followGps.set(true);
        same();
        followGps.set(false);
        same();
    });
});

describe("the lock and the endgame", () => {
    it("fixes the locked spot, which unlocking does not free", async () => {
        clock();
        await stay(10);
        lockSpot();
        startEndgame();
        expect(spotState.get()).toBe("locked");
        unlockSpot();
        go(200);
        await stay(5);
        expect(off(0)).toBeLessThan(1);
        expect(setSpot(north(200).lat, north(200).lng)).toBe(false);
        stopEndgame();
    });

    it("asks where the hider is if they had just left it", async () => {
        clock();
        await stay(10);
        lockSpot();
        go(120);
        await stay(5);
        startEndgame();
        expect(hider.get().spotFixed).toBeUndefined();
        stopEndgame();
    });

    it("still warns by the real position when the zone is left", async () => {
        clock();
        await stay(10);
        lockSpot();
        go(5000);
        await stay(15);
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
