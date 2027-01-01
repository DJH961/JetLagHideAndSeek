import { readdirSync, readFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));

import { hidingRadius, hidingRadiusUnits } from "@/lib/context";
import { reminder, zoneReminder } from "@/lib/game/hidingReminders";
import { records, writeRecords } from "@/lib/game/ledger";
import { gps, handPlace, noGps } from "@/lib/gps";
import { hider, INITIAL_HIDER } from "@/lib/hider";
import {
    awayFromZone,
    gpsView,
    handMayBeNoted,
    lockSpot,
    setSpot,
    setStation,
    spotDoubt,
    spotFromGps,
    spotMode,
    startEndgame,
    startHiderController,
    stopEndgame,
    whereSeen,
} from "@/lib/hiderController";
import { locationState } from "@/lib/share/gameRoom";
import {
    buildPresence,
    currentFix,
    parsePresence,
    stopSeekerLocation,
    watchSeekerLocation,
} from "@/lib/share/seekerLocation";

const HOME = { lat: 49.6, lng: 6.1 };
const FAR = { lat: 48.1, lng: 11.6 };
const station = { id: "node/1", name: "Alpha", ...HOME };
const north = (m: number) => ({ lat: HOME.lat + m / 111_195, lng: HOME.lng });
const MINUTE = 60_000;
const START = 1_800_000_000_000;

/** The real one of the phone; every use of it is counted. */
const phone = { used: 0, asked: 0, watches: new Map<number, any>() };
const position = (at: { lat: number; lng: number }) => ({
    coords: { latitude: at.lat, longitude: at.lng, accuracy: 8 },
});
const push = (at: { lat: number; lng: number }) =>
    phone.watches.forEach((ok) => ok(position(at)));
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

const clock = (minutes: number) =>
    writeRecords({
        "q:game": {
            hidingFrom: Date.now() - minutes * MINUTE,
            hidingMinutes: 30,
            plannedMinutes: 30,
            seekFrom: null,
            foundAt: null,
            pauses: [],
            team: "",
            hiders: [],
        },
    });

let stop: () => void;
beforeEach(async () => {
    vi.useFakeTimers({ now: START });
    Object.assign(phone, { used: 0, asked: 0 });
    phone.watches.clear();
    vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
    vi.stubGlobal("navigator", {
        permissions: { query: async () => ({ state: "granted" }) },
        geolocation: {
            watchPosition: (ok: PositionCallback) => {
                phone.watches.set(++phone.used, ok);
                return phone.used;
            },
            clearWatch: (id: number) => phone.watches.delete(id),
            getCurrentPosition: () => void phone.asked++,
        },
    });
    hidingRadius.set(500);
    hidingRadiusUnits.set("meters");
    noGps.set(true);
    handPlace.set(null);
    hider.set({ ...INITIAL_HIDER });
    stop = startHiderController({ debounceMs: 0 });
    await wait(10);
});
afterEach(async () => {
    stop();
    stopSeekerLocation();
    noGps.set(false);
    handPlace.set(null);
    hider.set({ ...INITIAL_HIDER });
    writeRecords({ "q:game": null });
    await wait(15_000);
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe("one way to the location", () => {
    it("nothing else in the app reads it", () => {
        const found = readdirSync("src", { recursive: true })
            .map((file) => `src/${file}`.replaceAll("\\", "/"))
            .filter((file) => /\.(ts|tsx|astro)$/.test(file))
            .filter((file) =>
                /navigator[?.!]*geolocation|name: "geolocation"/.test(
                    readFileSync(file, "utf8"),
                ),
            );
        expect(found).toEqual(["src/lib/gps.ts"]);
    });

    it("answers with the chosen place, also for those who wait", async () => {
        const [seen, failed] = [vi.fn(), vi.fn()];
        const id = gps()!.watchPosition(seen);
        gps()!.getCurrentPosition(seen, failed);
        await wait(10);
        expect(seen).not.toHaveBeenCalled();
        expect(failed.mock.calls[0][0].message).toMatch(/Set your place/);
        handPlace.set(FAR);
        await wait(10);
        expect(seen).toHaveBeenCalledTimes(1);
        expect(seen.mock.calls[0][0].coords).toMatchObject({
            latitude: FAR.lat,
            longitude: FAR.lng,
        });
        gps()!.clearWatch(id);
        handPlace.set(HOME);
        await wait(10);
        expect(seen).toHaveBeenCalledTimes(1);
        expect(phone).toMatchObject({ used: 0, asked: 0 });
    });

    it("switches those who watch, and a late answer does not come through", async () => {
        const seen = vi.fn();
        noGps.set(false);
        const id = gps()!.watchPosition(seen);
        const late = [...phone.watches.values()][0];
        push(HOME);
        expect(seen).toHaveBeenCalledTimes(1);
        handPlace.set(FAR);
        noGps.set(true);
        expect(phone.watches.size).toBe(0);
        late(position(HOME));
        await wait(10);
        expect(seen).toHaveBeenCalledTimes(2);
        expect(seen.mock.lastCall![0].coords.latitude).toBe(FAR.lat);
        noGps.set(false);
        push(HOME);
        expect(seen.mock.lastCall![0].coords.latitude).toBe(HOME.lat);
        gps()!.clearWatch(id);
        expect(phone.watches.size).toBe(0);
    });

    it("never gives a hider's spot to who watches", async () => {
        const [seen, once] = [vi.fn(), vi.fn()];
        const id = gps()!.watchPosition(seen);
        handPlace.set(FAR);
        hider.set({
            ...INITIAL_HIDER,
            enabled: true,
            station,
            spot: { ...HOME, updatedAt: START },
        });
        gps()!.getCurrentPosition(once);
        // Another role before the answer
        hider.set({ ...hider.get(), enabled: false });
        await wait(10);
        expect(once).not.toHaveBeenCalled();
        for (const [{ coords }] of seen.mock.calls) {
            expect(coords.latitude).toBe(FAR.lat);
        }
        gps()!.clearWatch(id);
    });
});

describe("a hider without GPS", () => {
    beforeEach(() => hider.set({ ...INITIAL_HIDER, enabled: true }));

    it("plays a whole round, and the phone is never asked", async () => {
        clock(20);
        setStation(station);
        expect(await spotFromGps()).toMatch(/without GPS/);
        await wait(6 * MINUTE);
        expect(reminder.get()).toMatchObject({ kind: "zone", state: "spot" });
        // Outside of the zone it is not enough
        setSpot(north(900).lat, north(900).lng);
        await wait(1000);
        expect(zoneReminder.get()?.state).toBe("spot");
        setSpot(north(100).lat, north(100).lng);
        await wait(1000);
        expect(zoneReminder.get()).toBeNull();
        expect(reminder.get()).toBeNull();
        expect(spotMode.get()).toBe("hand");
        await wait(60 * MINUTE);
        expect(awayFromZone.get()).toBe(0);
        expect(handMayBeNoted.get()).toBe(false);
        expect(gpsView.get().state).toBe("off");
        // However long ago it was set
        startEndgame();
        expect(spotMode.get()).toBe("endgame");
        expect(spotDoubt.get()).toBeNull();
        expect(setSpot(north(50).lat, north(50).lng)).toBe(true);
        stopEndgame();
        lockSpot();
        expect(spotMode.get()).toBe("lock");
        expect(
            Object.keys(records.get()).filter((k) => /flag/.test(k)),
        ).toEqual([]);
        expect(phone).toMatchObject({ used: 0, asked: 0 });
    });

    it("goes back to normal, with nothing of it left", async () => {
        clock(40);
        setStation(station);
        setSpot(north(100).lat, north(100).lng);
        noGps.set(false);
        expect(spotMode.get()).toBe("follows");
        expect(phone.watches.size).toBe(1);
        push(HOME);
        expect(whereSeen.get()).toMatchObject(HOME);
        hider.set({ ...hider.get(), gpsWrong: true });
        noGps.set(true);
        expect(phone.watches.size).toBe(0);
        expect(whereSeen.get()).toBeNull();
        expect(spotMode.get()).toBe("hand");
        noGps.set(false);
        expect(hider.get().gpsWrong).toBeUndefined();
        expect(spotMode.get()).toBe("follows");
    });
});

describe("a seeker without GPS", () => {
    it("shares the chosen place, and nothing of the device", async () => {
        const changed = vi.fn();
        noGps.set(false);
        watchSeekerLocation(changed);
        push(HOME);
        expect(currentFix()).toMatchObject(HOME);
        noGps.set(true);
        expect(currentFix()).toBeNull();
        expect(changed).toHaveBeenCalledTimes(2);
        expect(locationState.get().state).toBe("waiting");
        handPlace.set(FAR);
        await wait(10);
        expect(currentFix()).toMatchObject(FAR);
        expect(locationState.get().state).toBe("sharing");
        // It stays fresh for the others, though nobody moves
        await wait(20 * MINUTE);
        expect(Date.now() - currentFix()!.at).toBeLessThan(3 * MINUTE);
        expect(phone).toMatchObject({ asked: 0 });
        noGps.set(false);
        expect(currentFix()).toBeNull();
        push(HOME);
        expect(currentFix()).toMatchObject(HOME);
    });

    it("is marked for the others, and a hider's place stays out", () => {
        const fix = { ...FAR, accuracy: 5, at: START };
        const sent = buildPresence("Ann", false, true, fix, 0);
        expect(parsePresence(sent)).toEqual(sent);
        expect(sent).toMatchObject({ noGps: true, location: FAR });
        expect(buildPresence("Hal", true, true, fix, 0)).toEqual({
            name: "Hal",
            role: "hider",
            app: sent.app,
            noGps: true,
        });
        noGps.set(false);
        expect(buildPresence("Ann", false, true, fix, 0)).not.toHaveProperty(
            "noGps",
        );
    });
});
