/** The rules of holding a control, apart from the screen. */
import { atom } from "nanostores";

import { arrived, type Touch } from "@/lib/share/drafting";

/** Who made a draft, by question key, as far as this phone saw it arrive. */
export const makers = atom<Record<number, string>>({});
arrived.listen((added) => {
    if (added) makers.set({ ...makers.get(), [added.key]: added.by });
});

/** Who holds one control of a question; `drafting` drops old touches. */
export const holderOf = (
    all: Record<string, Touch>,
    questionKey: number,
    control: string,
) => all[`${questionKey}:${control}`] ?? null;

/** Who is at this draft right now, to ask before sending. */
export const busyWith = (all: Record<string, Touch>, questionKey: number) =>
    Object.entries(all).find(([id]) => id.startsWith(`${questionKey}:`))?.[1]
        .name ?? null;

const COLORS = ["#1F6FB2", "#A84300", "#6A3D9A", "#0B6E50", "#A01B62"];

/** The same colour for a name on every phone. */
export const playerColor = (name: string) =>
    COLORS[
        [...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % COLORS.length
    ];

/** What another seeker did to what I had changed, for the card. */
export const clashText = (by: string, fields: string[]) =>
    fields.some((f) => /^(lat|lng)/.test(f))
        ? `${by} moved the pin too`
        : `${by} changed this too`;
