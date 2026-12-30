import { beforeEach, describe, expect, it, vi } from "vitest";

// Leaflet itself needs a browser
vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));

import { endgameNews } from "@/components/EndgameBanner";
import { choosing, hideAt } from "@/components/hider/stationChoice";
import { hidingRadius, hidingRadiusUnits } from "@/lib/context";
import { writeRecords } from "@/lib/game/ledger";
import {
    hider,
    hidesLocation,
    INITIAL_HIDER,
    locationHidden,
} from "@/lib/hider";
import {
    followGps,
    removeHidingPlace,
    setHiderEnabled,
    setSpot,
    startEndgame,
    startHiderController,
    watchesGps,
} from "@/lib/hiderController";
import { mapOverlays } from "@/lib/mapOverlays";
import {
    showMyZone,
    startStationSearch,
    stationSearch,
} from "@/lib/searchStation";
import { room } from "@/lib/share/roomSession";

const MINUTE = 60_000;
const station = { id: "node/1", name: "Alpha", lat: 49.6, lng: 6.1 };
const spot = { lat: 49.601, lng: 6.101, updatedAt: 1 };

const clock = (over: boolean) =>
    writeRecords({
        "q:game": {
            size: "small",
            hidingFrom: Date.now() - (over ? 60 : 1) * MINUTE,
            hidingMinutes: 30,
            plannedMinutes: 30,
            seekFrom: null,
            foundAt: null,
            pauses: [],
            team: "",
            hiders: [],
        },
    });
const drawn = () => mapOverlays.get().hider?.map((x) => x.id);

startStationSearch();
startHiderController({ debounceMs: 0 });

beforeEach(() => {
    writeRecords({ "q:game": null });
    locationHidden.set(false);
    followGps.set(false);
    stationSearch.set(null);
    hidingRadius.set(500);
    hidingRadiusUnits.set("meters");
    hider.set({ ...INITIAL_HIDER, enabled: true, station, spot });
});

describe("removing the hiding place", () => {
    it("leaves nothing of it before a game", () => {
        startEndgame();
        hider.set({
            ...hider.get(),
            basisOverrides: { 1: "spot" },
            endgameInside: { a: 1 },
            hold: "hand",
        });
        expect(drawn()).toEqual(["hider-zone", "hider-station", "hider-spot"]);

        expect(removeHidingPlace()).toBe(true);

        const left = hider.get();
        expect(left).toMatchObject({
            ...INITIAL_HIDER,
            enabled: true,
            seenAt: left.seenAt,
        });
        expect(JSON.stringify(left)).not.toMatch(/Alpha|49\.6/);
        expect(drawn()).toBeUndefined();
        expect(endgameNews.get()).toBe(false);
    });

    it("works during the hiding time, not once the zone is fixed", () => {
        clock(false);
        expect(removeHidingPlace()).toBe(true);

        hider.set({ ...hider.get(), station, spot });
        room.set({
            id: "r",
            clientId: "me",
            name: "Hal",
            state: { records: {}, clockOffset: 0 },
        } as never);
        clock(true);
        expect(removeHidingPlace()).toBe(false);
        expect(hider.get()).toMatchObject({ station, spot });
        room.set(null);
    });

    it("stops GPS, which would bring the spot back", () => {
        vi.stubGlobal("navigator", {
            geolocation: { watchPosition: () => 1, clearWatch: () => {} },
        });
        followGps.set(true);
        expect(watchesGps.get()).toBe(true);
        removeHidingPlace();
        expect(watchesGps.get()).toBe(false);
        // It goes on with the next place
        expect(followGps.get()).toBe(true);
        vi.unstubAllGlobals();
    });

    it("removes a spot without a station too", () => {
        hider.set({ ...hider.get(), station: null });
        expect(removeHidingPlace()).toBe(true);
        expect(hider.get().spot).toBeNull();
    });
});

describe("hiding the location", () => {
    it("takes zone, station and spot off the map, and brings them back", () => {
        locationHidden.set(true);
        expect(drawn()).toBeUndefined();
        // GPS goes on, and must not draw it again
        setSpot(49.602, 6.102);
        hidingRadius.set(600);
        expect(drawn()).toBeUndefined();
        // Nothing of it is lost
        expect(hider.get().station).toEqual(station);

        locationHidden.set(false);
        expect(drawn()).toEqual(["hider-zone", "hider-station", "hider-spot"]);
    });

    it("closes the view of the own zone and keeps it closed", () => {
        showMyZone();
        expect(stationSearch.get()?.hider).toBe(true);
        locationHidden.set(true);
        expect(stationSearch.get()).toBeNull();
        showMyZone();
        expect(stationSearch.get()).toBeNull();
    });

    it("keeps quiet about the endgame, which goes on", () => {
        startEndgame();
        expect(endgameNews.get()).toBe(true);
        locationHidden.set(true);
        expect(endgameNews.get()).toBe(false);
        expect(hider.get().endgameSpans).toHaveLength(1);
    });

    it("drops the stops to choose from", () => {
        const stop = (id: string) => ({
            type: "Feature",
            geometry: { type: "Point", coordinates: [6.1, 49.6] },
            properties: { id, name: "Alpha" },
        });
        hideAt({ ...stop("a"), stops: [stop("a"), stop("b")] } as any);
        expect(choosing.get().choice).not.toBeNull();
        locationHidden.set(true);
        expect(choosing.get().choice).toBeNull();
    });

    it("is for hiders only, and over with the hiding place", () => {
        locationHidden.set(true);
        setHiderEnabled(false);
        expect(hidesLocation.get()).toBe(false);
        setHiderEnabled(true);
        expect(hidesLocation.get()).toBe(true);
        hider.set({ ...INITIAL_HIDER, enabled: true });
        expect(locationHidden.get()).toBe(false);
    });
});
