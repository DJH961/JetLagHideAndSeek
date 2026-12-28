// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
    (globalThis as any).caches = {
        open: async () => ({
            match: async () => undefined,
            put: async () => {},
            delete: async () => false,
            keys: async () => [],
        }),
    };
});

import { mapGeoLocation, questions } from "@/lib/context";
import {
    divisionOverlays,
    divisions,
    findDivisions,
    startDivisions,
} from "@/lib/divisions";
import { hider, INITIAL_HIDER } from "@/lib/hider";
import { mapOverlays } from "@/lib/mapOverlays";
import { room } from "@/lib/share/roomSession";
import { determineHiderAnswer } from "@/maps/hiderAnswer";
import { questionSchema } from "@/maps/schema";

const seekers = { lat: 49.6113, lng: 6.1294 };
const ettelbruck = { lat: 49.8475, lng: 6.1042 };
const station = { id: "s", name: "Ettelbruck", ...ettelbruck };
const ask = (type: string, adminLevel: number, data: object = {}) =>
    questionSchema.parse({
        id: type === "admin-measure" ? "measuring" : "matching",
        key: 1,
        data: { ...seekers, type, cat: { adminLevel }, ...data },
    });
const labels = () =>
    (mapOverlays.get().divisions ?? []).map((x: any) => x.label);

let fetched = 0;
beforeEach(() => {
    fetched = 0;
    vi.stubGlobal("fetch", async () => {
        fetched++;
        throw new TypeError("offline");
    });
});

describe("admin divisions for hiders", () => {
    it.each([
        [2, "Luxembourg", "Luxembourg"],
        [6, /^Canton .*Luxembourg/, /^Canton .*Diekirch/],
        [8, /^Commune .*Luxembourg/, /^Commune .*Ettelbr/],
        [9, /^City quarter /, null],
    ])("names both zones of level %i without a server", async (level, a, b) => {
        for (const type of ["zone", "letter-zone", "admin-measure"]) {
            const found = await findDivisions(ask(type, level), ettelbruck);
            expect(found.theirs!.name).toMatch(a);
            if (b) expect(found.own!.name).toMatch(b);
            else expect(found.own).toBeNull();
            expect(!!found.borders).toBe(type === "admin-measure");
            const drawn = divisionOverlays(found).map((x) => x.id);
            expect(drawn).toContain("theirs");
            expect(drawn.includes("borders")).toBe(type === "admin-measure");
        }
        expect(fetched).toBe(0);
    });

    it("answers a first letter question about communes offline, whatever the map", async () => {
        const place = mapGeoLocation.get();
        mapGeoLocation.set({
            ...place,
            properties: { ...place.properties, countrycode: "DE" },
        });
        const answer = await determineHiderAnswer(
            ask("letter-zone", 8),
            { ...INITIAL_HIDER, enabled: true, station },
            0.5,
            "kilometers",
        );
        expect(answer).toMatchObject({ status: "ok", answerId: "different" });
        mapGeoLocation.set(place);
    });

    describe("on the map", () => {
        let stop: () => void;
        beforeEach(() => {
            room.set({ state: { records: {} } } as any);
            hider.set({ ...INITIAL_HIDER, enabled: true, station });
            stop = startDivisions();
        });
        afterEach(() => {
            stop();
            questions.set([]);
            hider.set(INITIAL_HIDER);
            room.set(null);
        });

        it("shows what was asked, and stays once it is answered", async () => {
            questions.set([
                ask("zone", 6, { answered: false, submittedAt: 5 }),
            ]);
            await vi.waitFor(() => expect(labels()).toHaveLength(2));
            expect(labels()[0]).toMatch(/^You: Canton/);
            expect(labels()[1]).toMatch(/^Seekers: Canton/);
            questions.set([ask("zone", 6, { answered: true, submittedAt: 5 })]);
            expect(labels()).toHaveLength(2);
        });

        it("never shows a draft, nor anything to seekers", async () => {
            questions.set([ask("zone", 6, { answered: false })]);
            await new Promise((resolve) => setTimeout(resolve, 200));
            expect(divisions.get()).toEqual({});
            expect(labels()).toEqual([]);
            hider.set(INITIAL_HIDER);
            questions.set([
                ask("zone", 6, { answered: false, submittedAt: 5 }),
            ]);
            await new Promise((resolve) => setTimeout(resolve, 200));
            expect(divisions.get()).toEqual({});
            expect(mapOverlays.get().divisions).toBeUndefined();
        });
    });
});
