import { existsSync, readdirSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { AREA_PACKS, cardSchema, manifestSchema } from "@/lib/areas";
import { areaCards, loadAreaCards } from "@/lib/game/areaCards";
import { CURSES } from "@/lib/game/curses";
import { specOf } from "@/lib/game/curseSpecs";
import { questionsSchema } from "@/maps/schema";

const folders = readdirSync("src/areas", { withFileTypes: true })
    .filter((x) => x.isDirectory())
    .map((x) => x.name);
const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));

describe("area packs", () => {
    it("are all found, under the name of their folder", () => {
        expect(AREA_PACKS.map((x) => x.id)).toEqual([...folders].sort());
        const names = AREA_PACKS.map((x) => x.name);
        expect(new Set(names).size).toBe(names.length);
    });

    it.each(folders)("%s is complete", (id) => {
        const pack = manifestSchema.parse(read(`src/areas/${id}/area.json`));
        const has = (path: string, wanted: unknown) =>
            expect([path, existsSync(path)]).toEqual([path, !!wanted]);
        has(`src/areas/${id}/zones.json`, pack.zones);
        has(`src/areas/${id}/stations.json`, pack.stations);
        has(`src/areas/${id}/cards.json`, pack.cards);
        has(`public/areas/${id}/lines.json`, pack.lineData);
        has(`public/areas/${id}/service.json`, pack.timetable);
        if (pack.border) expect(pack.border.at(-1)).toEqual(pack.border[0]);
        // Levels, data and cards all need to know where the area is
        const known = pack.border ?? pack.ready?.outline;
        if (pack.levels || pack.lineData || pack.timetable || pack.zones) {
            expect(known).toBeDefined();
        }
        if (pack.cards) expect(pack.border ?? pack.ready).toBeDefined();
        if (pack.zones) expect(pack.levels).toBeDefined();
        for (const card of pack.cards
            ? read(`src/areas/${id}/cards.json`)
            : []) {
            cardSchema.parse(card);
            if (card.region) {
                expect(pack.cardRegions).toHaveProperty(card.region);
            }
        }
    });

    it("give every card an id of its own and keep those in use", async () => {
        await loadAreaCards(AREA_PACKS);
        const ids = [...CURSES, ...areaCards.get()].map((x) => x.id);
        expect(new Set(ids).size).toBe(ids.length);
        const local = Array.from({ length: 10 }, (_, i) => `lux-${i + 1}`);
        expect(ids).toEqual(expect.arrayContaining(local));
        for (const id of local) expect(specOf(id).details).not.toEqual([]);
    });
});

describe("a stored question of a kind which is gone", () => {
    it("is left out, and the others stay", () => {
        const at = { lat: 49.6, lng: 6.1 };
        const list = questionsSchema.parse([
            { id: "matching", data: { ...at, type: "same-line-group" } },
            {
                id: "matching",
                data: { ...at, type: "same-line", line: "bus 14" },
            },
        ]);
        expect(list.map((x) => (x.data as any).type)).toEqual(["same-line"]);
    });
});
