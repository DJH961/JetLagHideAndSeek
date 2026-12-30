import * as turf from "@turf/turf";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@nanostores/persistent", async () => {
    const { atom } = await import("nanostores");
    return { persistentAtom: (_: string, initial: unknown) => atom(initial) };
});

import { AREA_PACKS } from "@/lib/areas";
import { mapGeoJSON, mapGeoLocation, polyGeoJSON } from "@/lib/context";
import { areaCards, loadAreaCards } from "@/lib/game/areaCards";
import { canBeDone, draftOf } from "@/lib/game/curses";
import { curseChoice } from "@/lib/game/localCurses";

const square = (lng: number, lat: number) =>
    turf.featureCollection([
        turf.bboxPolygon([lng - 0.05, lat - 0.05, lng + 0.05, lat + 0.05]),
    ]) as any;
const shown = () => curseChoice.get().filter((c) => c.set === "area");
const start = mapGeoLocation.get();

beforeAll(() => loadAreaCards(AREA_PACKS));
beforeEach(() => {
    mapGeoLocation.set(start);
    mapGeoJSON.set(null);
    polyGeoJSON.set(null);
});

describe("the cards of Luxembourg", () => {
    it("show in the country only", () => {
        expect(shown()).toHaveLength(0);
        mapGeoJSON.set(square(6.13, 49.61)); // Luxembourg City
        expect(shown().map((c) => c.number)).toEqual(
            Array.from({ length: 10 }, (_, i) => String(i + 1)),
        );
        const countrywide = ["1", "2", "3", "4", "5", "6"];
        mapGeoJSON.set(square(6.1, 49.95)); // the north
        expect(shown().map((c) => c.number)).toEqual(countrywide);
        const box = (...b: [number, number, number, number]) =>
            turf.featureCollection([turf.bboxPolygon(b)]) as any;
        mapGeoJSON.set(box(5.73, 49.44, 6.53, 50.18)); // the whole country
        expect(shown().map((c) => c.number)).toEqual(countrywide);
        mapGeoJSON.set(box(5.98, 49.5, 6.3, 49.7)); // around the city
        expect(shown().map((c) => c.number)).toEqual(countrywide);
        mapGeoJSON.set(box(6.069, 49.561, 6.204, 49.655)); // the commune
        expect(shown()).toHaveLength(10);
        mapGeoJSON.set(square(6.64, 49.75)); // Trier
        expect(shown()).toHaveLength(0);
        polyGeoJSON.set(square(6.13, 49.61)); // drawn by hand
        expect(shown()).toHaveLength(10);
    });

    it("show by the place before its border is loaded", () => {
        mapGeoLocation.set({
            ...start,
            properties: {
                ...start.properties,
                extent: [49.655, 6.069, 49.561, 6.204],
            },
            geometry: { type: "Point", coordinates: [49.61, 6.13] },
        } as any);
        expect(shown()).toHaveLength(10);
    });

    it("block questions until done, but for the Polyglot", () => {
        for (const c of areaCards.get()) {
            const draft = draftOf(c, "small");
            expect(draft.number).toBe(c.number);
            expect(draft.task.length).toBeLessThanOrEqual(300);
            const polyglot = c.name === "Polyglot";
            expect(draft.blocks).toBe(!polyglot);
            expect(draft.minutes).toBe(polyglot ? 30 : null);
            if (polyglot) continue;
            const played = { ...draft, id: "x", at: 0, until: null };
            expect(canBeDone(played as any)).toBe(true);
        }
    });
});
