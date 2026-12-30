/**
 * The regional curses of the area packs. They are loaded only once a game has
 * some, see `regional.ts`; until then there is nothing about them.
 */
import { atom } from "nanostores";
import { z } from "zod";

import { type AreaPack, cardSchema, loadAreaFile } from "@/lib/areas";

import type { CurseCard } from "./curses";
import type { CurseSpec } from "./curseSpecs";

/** Those loaded so far, wherever the game is now. See also `localCards`. */
export const areaCards = atom<CurseCard[]>([]);
export const areaSpecs: Record<string, CurseSpec> = {};

const loading = new Map<string, Promise<void>>();

const load = async (pack: AreaPack) => {
    const list = z.array(cardSchema).parse(await loadAreaFile(pack, "cards"));
    for (const { id, spec } of list) {
        areaSpecs[id] = (spec ?? { details: [] }) as unknown as CurseSpec;
    }
    areaCards.set([
        ...areaCards.get(),
        // The spec has its own place
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        ...list.map(({ spec, ...c }, i) => ({
            ...c,
            pack: pack.id,
            set: "area" as const,
            // In the order of their numbers
            number: String(i + 1),
            ends: c.minutes ? ("time" as const) : ("done" as const),
        })),
    ]);
};

/** Once for each pack. After a failure the game goes on without them. */
export const loadAreaCards = async (packs: AreaPack[]) => {
    await Promise.all(
        packs
            .filter((pack) => pack.cards)
            .map((pack) => {
                const now =
                    loading.get(pack.id) ??
                    load(pack).catch((error) => {
                        loading.delete(pack.id);
                        console.warn("Regional curses not loaded", error);
                    });
                loading.set(pack.id, now);
                return now;
            }),
    );
};
