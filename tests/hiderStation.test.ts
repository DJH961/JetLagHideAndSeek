import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Leaflet itself needs a browser
vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));

import {
    back,
    choose,
    chooseStop,
    choosing,
    findNearest,
    hideAt,
    settle,
    startChange,
    stopChoosing,
    tapStation,
} from "@/components/hider/stationChoice";
import {
    selectedStation,
    shownStation,
    startStationsController,
} from "@/components/hider/stationsController";
import { pickOnMap } from "@/components/hider/useStationList";
import { panel } from "@/lib/appearance";
import { hidingRadius, hidingRadiusUnits } from "@/lib/context";
import { writeRecords } from "@/lib/game/ledger";
import { hider, INITIAL_HIDER } from "@/lib/hider";
import {
    hiderOverlays,
    setHiderEnabled,
    setSpot,
    setStation,
    zoneState,
} from "@/lib/hiderController";
import { mapPick } from "@/lib/mapOverlays";
import { showMyZone, stationSearch } from "@/lib/searchStation";
import { seekerDistances } from "@/lib/seekersOnMap";
import { LOCATION_FRESH_MS, type Player } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";

const stop = (id: string, lng: number, extra = {}) => ({
    type: "Feature" as const,
    geometry: { type: "Point" as const, coordinates: [lng, 49.6] },
    properties: { id, name: "Hamilius", ...extra },
});
/** One station with two platforms, and one with a single stop. */
const hamilius = {
    ...stop("node/1", 6.1),
    stops: [stop("node/1", 6.1), stop("node/2", 6.101)],
} as any;
const single = stop("node/9", 6.2, { name: "Um Bock" }) as any;
const stations = [hamilius, single];
const old = { id: "node/5", name: "Old", lat: 49.7, lng: 6.3 };

const id = () => hider.get().station?.id;
const tapAt = (lng: number, lat = 49.6) => {
    mapPick.get().pick!.onPick(lat, lng);
    settle(stations);
};

const MINUTE = 60_000;
/** A game whose hiding time ended, or is still running. */
const clock = (over: boolean, pauses: unknown[] = []) =>
    writeRecords({
        "q:game": {
            size: "small",
            hidingFrom: Date.now() - (over ? 60 : 1) * MINUTE,
            hidingMinutes: 30,
            plannedMinutes: 30,
            seekFrom: null,
            foundAt: null,
            pauses,
            team: "",
            hiders: [],
        },
    });

vi.stubGlobal("window", globalThis);
startStationsController();

beforeEach(() => {
    writeRecords({ "q:game": null });
    hider.set({ ...INITIAL_HIDER, enabled: true });
    stopChoosing();
    mapPick.set({});
    selectedStation.set("");
    hidingRadius.set(500);
    hidingRadiusUnits.set("meters");
});

describe("choosing a station", () => {
    it("leaves nothing of a station only looked at", () => {
        // This kept its zone on the map, in the colours of the chosen one
        selectedStation.set("node/9");
        shownStation.set({ id: "node/9", name: "x", lat: 49.6, lng: 6.2 });
        chooseStop(old);
        expect(selectedStation.get()).toBe("");
        expect(shownStation.get()).toBeNull();

        // Also when the same one is chosen again, or the role changes
        selectedStation.set("node/9");
        chooseStop({ ...old });
        expect(selectedStation.get()).toBe("");
        setHiderEnabled(false);
        selectedStation.set("node/9");
        setHiderEnabled(true);
        expect(selectedStation.get()).toBe("");
    });

    it("stops showing another station while the exact stop is asked", () => {
        selectedStation.set("node/9");
        hideAt(hamilius);
        expect(choosing.get().choice).not.toBeNull();
        expect(selectedStation.get()).toBe("");
        expect(shownStation.get()).toBeNull();
    });

    it("draws exactly the chosen stop, whatever was there before", () => {
        chooseStop(old);
        choose({ name: "Hamilius", stops: [old, { ...old, id: "node/6" }] });
        const drawn = () =>
            hiderOverlays(hider.get(), 500, "meters").map((x) =>
                x.type === "point" ? [x.id, x.lng] : [x.id],
            );
        // Still open: the old one holds
        expect(drawn()).toEqual([["hider-zone"], ["hider-station", 6.3]]);
        chooseStop({ ...old, id: "node/6", lng: 6.31 });
        expect(drawn()).toEqual([["hider-zone"], ["hider-station", 6.31]]);
    });

    it("asks for the platform, and a second tap says which", () => {
        chooseStop(old);
        startChange("");
        tapStation();
        tapAt(6.1002);
        expect(choosing.get().choice).toMatchObject({
            nearest: "node/1",
            tapped: true,
        });
        expect(id()).toBe("node/5");
        tapStation();
        tapAt(6.1012);
        expect(id()).toBe("node/2");
        expect(choosing.get()).toMatchObject({ choice: null, changing: false });
    });

    it("changes to another station while a platform is asked for", () => {
        hideAt(hamilius);
        expect(choosing.get().choice?.stops).toHaveLength(2);
        expect(id()).toBeUndefined();
        tapStation();
        tapAt(6.2);
        expect(id()).toBe("node/9");
        expect(choosing.get().choice).toBeNull();
    });

    it("goes back and cancels without a trace", () => {
        chooseStop(old);
        startChange("Old");
        hideAt(hamilius);
        tapStation();
        back();
        expect(mapPick.get().pick).toBeUndefined();
        expect(choosing.get()).toMatchObject({ choice: null, changing: true });
        stopChoosing();
        expect(choosing.get().changing).toBe(false);
        expect(id()).toBe("node/5");
    });

    it("disarms the tap once a station is chosen another way", () => {
        tapStation();
        setStation(old);
        expect(mapPick.get().pick).toBeUndefined();
        // Not a tap which something else waits for
        const other = { hint: "Other", onPick: () => {} };
        mapPick.setKey("pick", other);
        chooseStop({ ...old, id: "node/6" });
        expect(mapPick.get().pick).toBe(other);
        pickOnMap("Tap where you are", () => {});
        setHiderEnabled(false);
        expect(mapPick.get().pick).toBeUndefined();
    });

    it("opens the panel again for a tap on the full map", () => {
        tapStation();
        panel.set("map");
        mapPick.get().pick!.onPick(49.6, 6.1);
        expect(panel.get()).toBe("hider");
        expect(choosing.get().near).toMatchObject({ lng: 6.1 });
    });

    it("ignores a GPS position which comes too late", async () => {
        let found: PositionCallback = () => {};
        vi.stubGlobal("navigator", {
            geolocation: {
                getCurrentPosition: (ok: PositionCallback) => (found = ok),
            },
        });
        const finding = findNearest();
        expect(choosing.get().finding).toBe(true);
        chooseStop(old);
        found({
            coords: { latitude: 49.6, longitude: 6.2 },
        } as GeolocationPosition);
        await finding;
        settle(stations);
        expect(id()).toBe("node/5");
        expect(choosing.get().near).toBeNull();
        vi.unstubAllGlobals();
        vi.stubGlobal("window", globalThis);
    });

    it("keeps an open choice while GPS moves the spot", () => {
        chooseStop(old);
        hideAt(hamilius);
        setSpot(49.6, 6.1);
        expect(choosing.get().choice).not.toBeNull();
    });

    it("closes a choice whose stops are gone", () => {
        hideAt(hamilius);
        settle([...stations]);
        expect(choosing.get().choice).not.toBeNull();
        settle([single]);
        expect(choosing.get()).toMatchObject({ choice: null });
        expect(choosing.get().problem).toContain("Choose again");
    });

    it("ends the view of the zone before", () => {
        chooseStop(old);
        showMyZone();
        expect(stationSearch.get()?.stationId).toBe("node/5");
        chooseStop({ ...old, id: "node/6" });
        expect(stationSearch.get()).toBeNull();
    });
});

describe("the zone after the hiding time", () => {
    beforeEach(() => {
        room.set({
            id: "r",
            clientId: "me",
            name: "Hal",
            state: { records: {}, clockOffset: 0 },
        } as never);
    });
    afterEach(() => room.set(null));

    it("can be corrected without a room, where nobody could agree", () => {
        room.set(null);
        setStation(old);
        clock(true);
        expect(zoneState.get()).toBe("free");
        expect(setStation({ ...old, id: "node/7" })).toBe(true);
    });

    it("is fixed, also for another platform, but the spot is free", () => {
        clock(false);
        expect(setStation(old)).toBe(true);
        expect(setStation({ ...old, id: "node/6" })).toBe(true);
        clock(true);
        expect(zoneState.get()).toBe("locked");
        expect(setStation({ ...old, id: "node/7", lng: 6.3001 })).toBe(false);
        // The same long press place, somewhere else
        expect(setStation(null)).toBe(false);
        expect(id()).toBe("node/6");
        setSpot(49.71, 6.3);
        expect(hider.get().spot).toMatchObject({ lat: 49.71 });
        // Another role in between frees nothing
        setHiderEnabled(false);
        setHiderEnabled(true);
        expect(setStation({ ...old, id: "node/7" })).toBe(false);
        expect(id()).toBe("node/6");
    });

    it("is fixed while paused, too", () => {
        setStation(old);
        clock(true, [{ from: Date.now() - MINUTE, to: null }]);
        expect(setStation({ ...old, id: "node/7" })).toBe(false);
    });

    it("lets a first station be chosen late", () => {
        clock(true);
        expect(setStation(old)).toBe(true);
        expect(setStation({ ...old, id: "node/7" })).toBe(false);
    });

    it("moves a chosen point only with the seekers' yes, once", () => {
        const point = { ...old, id: "custom" };
        setStation(point);
        clock(true);
        expect(setStation({ ...point, lng: 6.4 })).toBe(false);
        writeRecords({
            "q:request-1": {
                id: "1",
                type: "zone",
                state: "agreed",
                at: Date.now(),
                from: "hider",
                by: "Hal",
            },
        });
        // One stop is confirmed first, so that a wrong tap costs nothing
        choose({ name: "Um Bock", stops: [{ ...point, lng: 6.4 }] });
        expect(hider.get().station?.lng).toBe(6.3);
        chooseStop(choosing.get().choice!.stops[0]);
        expect(hider.get().station?.lng).toBe(6.4);
        expect(setStation(old)).toBe(false);
        writeRecords({ "q:request-1": null });
    });
});

describe("how far the seekers are", () => {
    const now = 10_000_000;
    const seeker = (clientId: string, lng?: number, age = 0): Player => ({
        clientId,
        name: clientId,
        role: "seeker",
        seenAt: now,
        isMe: false,
        ...(lng && {
            location: { lat: 49.6, lng, accuracy: 5, at: now - age },
        }),
    });
    const station = { id: "a", name: "A", lat: 49.6, lng: 6.1 };
    const list = [
        seeker("Quiet"),
        seeker("Far", 6.3),
        seeker("Near", 6.11, LOCATION_FRESH_MS),
        { ...seeker("Hal", 6.1), role: "hider" as const },
    ];

    it("lists them nearest first, and says what is old or missing", () => {
        const found = seekerDistances(list, { station, spot: null }, now)!;
        expect(found.from).toBe("station");
        expect(found.seekers.map((s) => [s.name, s.stale])).toEqual([
            ["Near", true],
            ["Far", false],
            ["Quiet", false],
        ]);
        expect(found.seekers[0].metres).toBeCloseTo(721, -1);
        expect(found.seekers[2].metres).toBeNull();
    });

    it("measures from the spot when there is one", () => {
        const spot = { lat: 49.6, lng: 6.3, updatedAt: 1 };
        const found = seekerDistances(list, { station, spot }, now)!;
        expect(found.from).toBe("spot");
        expect(found.seekers[0]).toMatchObject({ name: "Far", metres: 0 });
        expect(
            seekerDistances(list, { station: null, spot: null }, now),
        ).toBeNull();
    });
});
