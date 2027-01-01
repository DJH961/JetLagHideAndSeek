import * as turf from "@turf/turf";
import { type ComponentType, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Leaflet itself needs a browser
vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));

import {
    TRY_TYPES,
    TryFoot,
    TryKind,
    TryQuestions,
} from "@/components/hider/TryQuestions";
import { HiderPanel } from "@/components/HiderPanel";
import {
    hidingRadius,
    hidingRadiusUnits,
    mapGeoJSON,
    questions,
    trainStations,
} from "@/lib/context";
import type { Entry } from "@/lib/game/catalog";
import { records } from "@/lib/game/ledger";
import { hider, INITIAL_HIDER, locationHidden } from "@/lib/hider";
import { mapOverlays } from "@/lib/mapOverlays";
import { openPage, resetPages } from "@/lib/panelPages";
import { roundCount } from "@/lib/share/gameEvents";
import { room } from "@/lib/share/roomSession";
import {
    addTried,
    buildQuestion,
    NOTHING_TRIED,
    setSeekers,
    stationPool,
    together,
    triedData,
    tryOne,
    tryOverlays,
    tryState,
} from "@/lib/tryQuestions";

const at = { lat: 49.6, lng: 6.1 };
const near = { id: "node/1", name: "Alpha", lat: 49.605, lng: 6.1 };
const far = { id: "node/2", name: "Beta", lat: 49.7, lng: 6.1 };

const zone = ({ id, name, lat, lng }: typeof near) =>
    turf.circle([lng, lat], 0.5, {
        units: "kilometers",
        properties: turf.point([lng, lat], { id, name }),
    }) as any;

const radar: Entry = {
    type: "radius",
    subject: "radius:2kilometers",
    label: "Radar 2 km",
    name: "2 km",
    distance: { value: 2, unit: "kilometers" },
};

const tryBoth = async () => {
    const signal = new AbortController().signal;
    const pool = await stationPool(signal);
    return Promise.all(
        tryState
            .get()
            .list.map((tried) =>
                tryOne(tried, at, [near, far], pool, 500, "meters", signal),
            ),
    );
};

beforeEach(() => {
    hidingRadius.set(500);
    hidingRadiusUnits.set("meters");
    locationHidden.set(false);
    hider.set({ ...INITIAL_HIDER, enabled: true, station: near });
    tryState.set(NOTHING_TRIED);
    mapGeoJSON.set(
        turf.featureCollection([turf.bboxPolygon([5.8, 49.4, 6.4, 49.9])]),
    );
    trainStations.set([zone(near), zone(far)]);
});

describe("trying questions", () => {
    it("answers for each station and counts what stays", async () => {
        setSeekers("tap", at);
        addTried(radar, radar.label, triedData(radar));
        const rows = await tryBoth();

        const [own, other] = rows[0].results;
        expect(own.answer).toMatchObject({ status: "ok", label: "Inside" });
        expect(other.answer).toMatchObject({ status: "ok", label: "Outside" });
        expect([...own.left!]).toEqual([near.id]);
        expect([...other.left!]).toEqual([far.id]);
        expect(together(rows, 0)).toEqual({ left: own.left, counted: 1 });
    });

    it("counts several questions together", async () => {
        const wide: Entry = {
            ...radar,
            distance: { value: 50, unit: "kilometers" },
        };
        addTried(wide, "Radar 50 km", triedData(wide));
        addTried(radar, radar.label, triedData(radar));
        const rows = await tryBoth();
        expect(rows[0].results[0].left!.size).toBe(2);
        expect(together(rows, 0).left!.size).toBe(1);
        expect(together(rows, 0).counted).toBe(2);
    });

    it("asks a thermometer from the assumed seekers to the second tap", () => {
        const entry: Entry = { ...radar, type: "thermometer" };
        addTried(entry, "Thermometer", triedData(entry, { end: far }));
        expect(buildQuestion(tryState.get().list[0], at)).toMatchObject({
            id: "thermometer",
            data: { latA: at.lat, latB: far.lat },
        });
    });

    it("leaves the questions and the room's records alone", async () => {
        const before = [questions.get(), records.get(), room.get()];
        setSeekers("tap", at);
        addTried(radar, radar.label, triedData(radar));
        await tryBoth();
        expect(tryState.get().list).toHaveLength(1);
        expect(questions.get()).toEqual([]);
        expect([questions.get(), records.get(), room.get()]).toEqual(before);
    });

    it("forgets everything at a new round", () => {
        setSeekers("tap", at);
        addTried(radar, radar.label, triedData(radar));
        roundCount.set(roundCount.get() + 1);
        expect(tryState.get()).toEqual(NOTHING_TRIED);
    });

    it("draws the assumed seekers and circles", () => {
        setSeekers("tap", at);
        addTried(radar, radar.label, triedData(radar));
        expect(tryOverlays(tryState.get()).map((x) => x.type)).toEqual([
            "point",
            "area",
        ]);
        // The map cannot draw a seeker without
        expect(tryOverlays(tryState.get())[0]).toMatchObject({
            player: { names: [] },
        });
        expect(tryOverlays(NOTHING_TRIED)).toEqual([]);
    });
});

describe("the pages in the Hideout", () => {
    const render = (page: ComponentType) =>
        renderToStaticMarkup(createElement(page));

    it("offers the kinds of questions at first", () => {
        setSeekers("tap", at);
        const html = render(TryQuestions);
        expect(html).toContain("Seekers at");
        expect(html).toContain("Tap the map");
        // Weather only comes with its house rule
        for (const { id, label } of TRY_TYPES) {
            if (id === "weather") expect(html).not.toContain(label);
            else expect(html).toContain(label);
        }
        expect(html).not.toContain("Photo");
        expect(html).toContain("Nothing is sent");
        expect(render(TryFoot)).toBe("");
        expect(mapOverlays.get().tryQuestions).toBeUndefined();
    });

    it("shows what was tried", () => {
        setSeekers("tap", at);
        addTried(radar, radar.label, triedData(radar));
        const html = render(TryQuestions);
        expect(html).toContain("Try a question");
        expect(html).toContain("Compare with another station");
        expect(html).toContain("You would answer");
        expect(html).toContain("Remove Radar 2 km");
        expect(html).not.toContain("Photo");
        const matching = renderToStaticMarkup(
            createElement(TryKind, { type: "matching" }),
        );
        expect(matching).not.toContain("Line family");
    });

    it("is not there for seekers, or with the location hidden", () => {
        openPage("hider", "try");
        const panel = () => render(HiderPanel);
        expect(panel()).toContain("Seekers at");
        locationHidden.set(true);
        expect(panel()).not.toContain("Seekers at");
        locationHidden.set(false);
        hider.set(INITIAL_HIDER);
        expect(panel()).not.toContain("Seekers at");
        resetPages("hider");
    });
});
