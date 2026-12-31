import * as turf from "@turf/turf";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { popups } = vi.hoisted(() => ({ popups: [] as any[] }));

// Leaflet itself needs a browser
vi.mock("leaflet", () => {
    const layer = (): any =>
        new Proxy(() => {}, {
            get: (_, name) =>
                name === "toBounds" ? () => ({}) : () => layer(),
        });
    return {
        latLngBounds: layer,
        latLng: layer,
        marker: layer,
        divIcon: layer,
        canvas: layer,
        circleMarker: layer,
        polyline: layer,
        geoJSON: layer,
        layerGroup: layer,
        popup: () => {
            const popup: any = {
                setLatLng: () => popup,
                setContent: (node: any) => ((popup.node = node), popup),
                openOn: () => popups.push(popup),
            };
            return popup;
        },
    };
});
vi.mock("@/components/map/view", () => ({
    bringIntoView: () => {},
    coveredHeight: () => 0,
    TOP_INSET: 56,
}));
vi.mock("@/components/game/NoticeToast", () => ({ noticeToast: () => {} }));

import {
    dotReach,
    selectedStation,
    shownStation,
    startStationsController,
    tapMap,
} from "@/components/hider/stationsController";
import { fillContextMenu } from "@/components/map/contextMenu";
import {
    displayHidingZones,
    displayHidingZonesStyle,
    drawingQuestionKey,
    leafletMapContext,
    questionFinishedMapData,
    questions,
    trainStations,
} from "@/lib/context";
import { houseRules, sizeNow, writeRecords } from "@/lib/game/ledger";
import { hasTentacles } from "@/lib/game/rules";
import { hider, INITIAL_HIDER } from "@/lib/hider";
import { drawArea, mapPick } from "@/lib/mapOverlays";
import { questionSchema } from "@/maps/schema";

/** One pixel is a ten thousandth of a degree. */
const pixel = 1e-4;
const zone = (id: string, lng: number) =>
    turf.circle([lng, 0], 400, {
        units: "meters",
        properties: turf.point([lng, 0], { id, name: id }),
    }) as any;

const menu: { text: string; callback: (e: any) => void }[] = [];
const map: any = {
    getZoom: () => 14,
    getSize: () => ({ x: 375, y: 600 }),
    on: () => map,
    off: () => map,
    once: () => map,
    eachLayer: () => {},
    hasLayer: () => false,
    getPane: () => ({ style: {} }),
    createPane: () => ({ style: {} }),
    closePopup: () => {},
    latLngToContainerPoint: ([lat, lng]: [number, number]) => ({
        distanceTo: (p: { x: number; y: number }) =>
            Math.hypot(lng / pixel - p.x, lat / pixel - p.y),
    }),
    contextmenu: {
        removeAllItems: () => (menu.length = 0),
        addItem: (item: any) => menu.push(item),
    },
};
const tap = (lng: number, lat = 0, on = "canvas") =>
    tapMap(map, {
        latlng: { lat, lng, wrap: () => ({ lat, lng }) },
        containerPoint: { x: lng / pixel, y: lat / pixel },
        originalEvent: {
            target: {
                closest: (selector: string) => (selector === on ? {} : null),
            },
        },
    } as any);
const settle = () => new Promise((done) => setTimeout(done, 10));

vi.stubGlobal("window", globalThis);
vi.stubGlobal("document", {
    createElement: () => ({
        children: [] as any[],
        append(...all: any[]) {
            this.children = all;
        },
    }),
    documentElement: {},
});
vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
startStationsController();
afterAll(() => {
    leafletMapContext.set(null as any);
});

beforeEach(async () => {
    writeRecords({ "q:game": null, "q:rules": null });
    hider.set(INITIAL_HIDER);
    questions.set([]);
    popups.length = 0;
    drawArea.set(false);
    drawingQuestionKey.set(-1);
    mapPick.set({});
    displayHidingZones.set(true);
    displayHidingZonesStyle.set("stations");
    questionFinishedMapData.set(null);
    leafletMapContext.set(map);
    trainStations.set([zone("a", 0), zone("b", 0.003), zone("c", 0.1)]);
    shownStation.set(null);
    selectedStation.set("");
    await settle();
});

describe("one selection at a time", () => {
    it("ends the zone when another station is marked", () => {
        selectedStation.set("a");
        expect(shownStation.get()?.id).toBe("a");
        // As the list of the setup does
        shownStation.set({ id: "b", name: "b", lat: 0, lng: 0.003 });
        expect(selectedStation.get()).toBe("");
        expect(shownStation.get()?.id).toBe("b");
        selectedStation.set("c");
        expect(shownStation.get()?.id).toBe("c");
        selectedStation.set("a");
        expect(shownStation.get()?.id).toBe("a");
    });

    it("keeps the zone when the same station is marked again", () => {
        selectedStation.set("a");
        shownStation.set({ id: "a", name: "a", lat: 0, lng: 0 });
        expect(selectedStation.get()).toBe("a");
    });

    it("ends both, whichever is closed", () => {
        selectedStation.set("a");
        shownStation.set(null);
        expect(selectedStation.get()).toBe("");
        selectedStation.set("a");
        selectedStation.set("");
        expect(shownStation.get()).toBeNull();
    });
});

describe("taps on the map", () => {
    it("select the nearest dot within reach of a finger", async () => {
        tap(0.0012);
        expect(selectedStation.get()).toBe("a");
        selectedStation.set("");
        await settle();
        tap(0.0018);
        expect(selectedStation.get()).toBe("b");
        // Hundreds of dots close together ask for a closer tap
        expect(dotReach(11)).toBeLessThan(dotReach(15));
    });

    it("clear the selection next to everything, but not in its zone", () => {
        selectedStation.set("a");
        tap(0.05, 0.05, ".leaflet-interactive");
        expect(selectedStation.get()).toBe("a");
        tap(0.05, 0.05);
        expect(selectedStation.get()).toBe("");
        expect(shownStation.get()).toBeNull();
    });

    it("select a zone tapped into, with few of them", async () => {
        displayHidingZonesStyle.set("zones");
        await settle();
        tap(0.1, 0.003);
        expect(selectedStation.get()).toBe("c");
        await settle();
        tap(0.1, 0.0031);
        expect(selectedStation.get()).toBe("c");
    });

    it.each([
        ["drawing the area", () => drawArea.set(true)],
        ["drawing a question", () => drawingQuestionKey.set(5)],
        [
            "picking a place",
            () => mapPick.set({ pick: { hint: "", onPick: () => {} } }),
        ],
    ])("do nothing while %s", (_, start) => {
        start();
        tap(0);
        expect(selectedStation.get()).toBe("");
        shownStation.set({ id: "x", name: "x", lat: 0, lng: 0 });
        tap(0.05, 0.05);
        expect(shownStation.get()?.id).toBe("x");
    });
});

describe("the long press menu", () => {
    const texts = () => {
        fillContextMenu(map);
        return menu.map((x) => x.text);
    };
    const press = (text: string) => {
        fillContextMenu(map);
        menu.find((x) => x.text === text)!.callback({
            latlng: { lat: 1, lng: 2, wrap: () => ({ lng: 2 }) },
        });
    };
    // The first button of the row under the text
    const confirm = () => popups.at(-1).node.children[2].children[0].onclick();

    it("asks before it rules out a country", () => {
        press("Exclude country");
        expect(questions.get()).toEqual([]);
        confirm();
        expect(questions.get()).toHaveLength(1);
        expect(questions.get()[0].data.answered).toBe(true);
    });

    it("does not offer that during a game", () => {
        press("Exclude country");
        writeRecords({
            "q:game": { hidingFrom: 0, foundAt: null, pauses: [], hiders: [] },
        });
        expect(texts()).not.toContain("Exclude country");
        // Nor with a question still open from before
        confirm();
        expect(questions.get()).toEqual([]);
    });

    it("asks before it replaces a station or a spot", () => {
        hider.set({ ...INITIAL_HIDER, enabled: true });
        press("Set my station here");
        press("Set my spot here");
        const { station, spot } = hider.get();
        expect([station?.lat, spot?.lat, popups.length]).toEqual([1, 1, 0]);

        const old = { id: "old", name: "Old", lat: 5, lng: 5 };
        hider.set({ ...hider.get(), station: old });
        press("Set my station here");
        expect(hider.get().station).toEqual(old);
        confirm();
        expect(hider.get().station?.lat).toBe(1);
        // Another station lets the spot follow GPS again, at the same place
        const kept = hider.get().spot;
        expect(kept).toMatchObject({ lat: spot!.lat, lng: spot!.lng });
        press("Set my spot here");
        expect(hider.get().spot).toBe(kept);
        confirm();
        expect(hider.get().spot).not.toBe(kept);
    });

    it("offers tentacles only where the game has them", () => {
        const offered = () => texts().includes("Add tentacles");
        for (const size of ["small", "medium"]) {
            for (const smallTentacles of [false, true]) {
                writeRecords({
                    "q:game": {
                        size,
                        hidingFrom: 0,
                        foundAt: null,
                        pauses: [],
                        hiders: [],
                    },
                    "q:rules": { smallTentacles },
                });
                expect(offered()).toBe(
                    hasTentacles(sizeNow.get(), houseRules.get()),
                );
                expect(offered()).toBe(size !== "small" || smallTentacles);
            }
        }
    });

    it("adds a kind of place the game has, and keeps it when rules change", () => {
        const play = (size: string, rules: object) =>
            writeRecords({
                "q:game": {
                    size,
                    hidingFrom: 0,
                    foundAt: null,
                    pauses: [],
                    hiders: [],
                },
                "q:rules": { veto: "block", ...rules },
            });
        const last = () => questions.get().at(-1)!.data;
        const own = { tentacleNear: { value: 3, unit: "miles" } };
        play("medium", own);
        press("Add tentacles");
        const asked = { locationType: "museum", radius: 3, unit: "miles" };
        expect(last()).toMatchObject(asked);
        // Also what the schema fills in
        const filled = questionSchema.parse({
            id: "tentacles",
            data: { lat: 1, lng: 1, locationType: "library" },
        });
        expect(filled.data).toMatchObject({ radius: 3, unit: "miles" });

        play("medium", { tentacles: "none" });
        expect(texts()).not.toContain("Add tentacles");
        expect(last()).toMatchObject(asked);
        expect(
            questionSchema.parse(structuredClone(questions.get().at(-1))).data,
        ).toMatchObject(asked);
    });
});
