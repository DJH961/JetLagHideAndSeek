/**
 * What the one row on top of the map has to say. Each part of the app tells it
 * here in a few words; the row shows what matters most and lists the rest.
 */
import type { LucideIcon } from "lucide-react";
import { atom } from "nanostores";

export type TopItem = {
    id: string;
    /** Higher goes first, see `RANK`. */
    rank: number;
    Icon: LucideIcon;
    /** As short as can be: there is room for about 20 characters. */
    text: string;
    /** A time or a sign after the text. */
    end?: string;
    /** `ask` waits for this player, `warn` has gone wrong. */
    tone?: "ask" | "warn" | "curse";
    /** Good to know: an icon only, never the text. */
    quiet?: boolean;
    /** Straight to it. Without this a tap opens the list. */
    onTap?: () => void;
};

/** What matters most, in one place so that it can be weighed. */
export const RANK = {
    request: 90,
    answer: 88,
    penalty: 85,
    done: 80,
    away: 75,
    endgame: 60,
    standstill: 58,
    frozen: 55,
    check: 50,
    curse: 45,
    search: 42,
    location: 40,
    restSoon: 35,
    sent: 30,
    trap: 25,
    start: 15,
    note: 10,
} as const;

/** Sorted, the most important one first. */
export const topItems = atom<TopItem[]>([]);
/** Whether the list below the row is open. */
export const topOpen = atom(false);

export const setTopItem = (id: string, item: TopItem | null) => {
    const rest = topItems.get().filter((x) => x.id !== id);
    const next = item
        ? [...rest, item].sort(
              (a, b) =>
                  Number(!!a.quiet) - Number(!!b.quiet) ||
                  b.rank - a.rank ||
                  a.id.localeCompare(b.id),
          )
        : rest;
    topItems.set(next);
    if (!next.length) topOpen.set(false);
};
