/**
 * What the one row on top of the map has to say. Each part of the app tells it
 * here in a few words; the row shows what matters most and lists the rest.
 * Whatever is new gets the row to itself for a moment first, and keeps a dot
 * until somebody tapped it or opened the list, so that nothing comes up
 * unnoticed.
 */
import { persistentAtom } from "@nanostores/persistent";
import type { LucideIcon } from "lucide-react";
import { atom } from "nanostores";

import type { Kind } from "@/lib/kinds";
import { isLooking } from "@/lib/looking";

/** `ask` waits for this player, `warn` has gone wrong. */
export type TopTone = "ask" | "warn" | "curse";

export type TopItem = {
    id: string;
    /** Higher goes first, see `RANK`. */
    rank: number;
    Icon: LucideIcon;
    /** As short as can be: there is room for about 20 characters. */
    text: string;
    /** A time or a sign after the text. */
    end?: string;
    /** A second line, for a question or a curse; it holds the time then. */
    sub?: string;
    /** A question: drawn as its plate, with the icon on this kind's colour. */
    kind?: Kind;
    /** Its key, if it may have a colour of its own. */
    of?: number;
    /** Over, and about to go. */
    done?: boolean;
    /** An answer which the other side sees only when the time is up. */
    scheduled?: boolean;
    /** This player did it, so nobody has to notice it: no dot. */
    mine?: boolean;
    /** How many curses there are. */
    count?: number;
    /** What is read out, if the text alone does not say it. */
    say?: string;
    /** No questions while it is on: a sign, as the name needs the room. */
    blocks?: boolean;
    /** None for what merely goes on, such as the endgame. */
    tone?: TopTone;
    /** Good to know: an icon only, but for the moment when it is new. */
    quiet?: boolean;
    /** What it is about. It is news again once something joins these. */
    about?: string[];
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
    lateClock: 59,
    split: 57,
    frozen: 55,
    check: 50,
    curse: 45,
    /** Above the curses, which are no matter for a hider. */
    scheduled: 46,
    /** For seekers only a curse is a time limit. */
    waiting: 44,
    search: 42,
    location: 40,
    restSoon: 35,
    trap: 25,
    start: 15,
    note: 10,
} as const;

/** How long something new has the row to itself. */
export const NEWS_MS = 6000;
/** Gone and back within this is not new: parts of the app are drawn anew. */
export const SAME_MS = 2000;
/** What comes up so soon after the start was there before, with no memory. */
export const OPENING_MS = 4000;
/** What was there last time may take this long, such as the first location. */
export const REMEMBER_MS = 20_000;
/** An older memory is of another game. */
const FORGET_MS = 12 * 60 * 60_000;
/** How often to look whether the sheet over the map is gone. */
const RETRY_MS = 500;

/** Sorted, the most important one first. */
export const topItems = atom<TopItem[]>([]);
/** Whether the list below the row is open. */
export const topOpen = atom(false);
/** Those which have come up and still wait for their moment in the row. */
export const topNews = atom<string[]>([]);
/** Those with a dot: nobody has looked since they came up. */
export const topUnseen = atom<string[]>([]);
/** Those which had a dot when the list was opened. */
export const topFresh = atom<string[]>([]);

type Known = { at: number; items: Record<string, string[]> };

/** What was there last, so that opening the app tells only what is new. */
const known = persistentAtom<Known>(
    "topKnown",
    { at: 0, items: {} },
    { encode: JSON.stringify, decode: JSON.parse },
);

let startedAt: number | null = null;
let remembered: Known["items"] | null = null;
/** Without one, nothing tells what is new right after the start. */
let hasMemory = false;
const gone = new Map<string, { at: number; about: string[] }>();

/** Called once the lines are there which have something to say from the start. */
export const startTop = (now = Date.now()) => {
    startedAt = now;
};

/** For tests: as after opening the app anew, or for the first time. */
export const resetTop = (again = false) => {
    clearTimeout(timer);
    timer = undefined;
    startedAt = null;
    remembered = null;
    gone.clear();
    topItems.set([]);
    topOpen.set(false);
    const memory = known.get();
    for (const list of [topNews, topUnseen, topFresh]) list.set([]);
    known.set(again ? memory : { at: 0, items: {} });
};

const isNews = ({ id, about = [] }: TopItem, now: number) => {
    const { at, items } = known.get();
    // Read before the first change of this visit
    if (!remembered) {
        remembered = now - at < FORGET_MS ? { ...items } : {};
        hasMemory = Object.keys(remembered).length > 0;
    }
    const left = gone.get(id);
    const before =
        topItems.get().find((x) => x.id === id) ??
        (left && now - left.at <= SAME_MS ? left : undefined);
    if (before) return about.some((x) => !(before.about ?? []).includes(x));
    if (startedAt === null || now - startedAt < REMEMBER_MS) {
        const last = remembered[id];
        delete remembered[id];
        if (last) return about.some((x) => !last.includes(x));
    }
    // With nothing to go by, all that is there from the start is old
    return hasMemory || (startedAt !== null && now - startedAt > OPENING_MS);
};

/** What nobody has seen yet is news again if the app is closed before. */
const remember = (now: number) => {
    const opening = startedAt === null || now - startedAt < REMEMBER_MS;
    const items = opening ? { ...remembered } : {};
    for (const { id, about = [] } of topItems.get()) {
        if (!topNews.get().includes(id)) items[id] = about;
    }
    if (JSON.stringify(items) !== JSON.stringify(known.get().items)) {
        known.set({ at: now, items });
    }
};
topNews.listen(() => remember(Date.now()));

let timer: ReturnType<typeof setTimeout> | undefined;
/** Shows the first of the news for its time, once somebody can see it. */
const runNews = () => {
    if (timer || !topNews.get().length) return;
    const seen = isLooking();
    timer = setTimeout(
        () => {
            timer = undefined;
            if (seen && isLooking()) topNews.set(topNews.get().slice(1));
            runNews();
        },
        seen ? NEWS_MS : RETRY_MS,
    );
};
if (typeof document !== "undefined") {
    // Its whole time again after the phone was in the pocket
    document.addEventListener?.("visibilitychange", () => {
        clearTimeout(timer);
        timer = undefined;
        if (document.visibilityState === "visible") runNews();
    });
}

const without = (list: string[], id: string) => list.filter((x) => x !== id);

/** Somebody has looked at it. */
export const markSeen = (id: string) => {
    if (topNews.get()[0] === id) {
        clearTimeout(timer);
        timer = undefined;
    }
    topNews.set(without(topNews.get(), id));
    topUnseen.set(without(topUnseen.get(), id));
    runNews();
};

topOpen.listen((open) => {
    if (!open) return;
    topFresh.set(topUnseen.get());
    clearTimeout(timer);
    timer = undefined;
    topNews.set([]);
    topUnseen.set([]);
});

/** What the row says in words; the rest are icons. */
export const leadOf = (
    items: TopItem[],
    news: string[],
): TopItem | undefined => {
    const fresh = news.flatMap((id) => items.find((x) => x.id === id) ?? []);
    // What went wrong does not wait for its turn among the news
    const urgent = fresh.find((x) => x.tone === "warn") ?? fresh[0];
    return urgent ?? (items[0]?.quiet ? undefined : items[0]);
};

/** What waits for this player goes before what merely goes on. */
const pressing = ({ tone }: TopItem) => tone === "ask" || tone === "warn";

export const setTopItem = (
    id: string,
    item: TopItem | null,
    now = Date.now(),
) => {
    const old = topItems.get().find((x) => x.id === id);
    const news = !!item && isNews(item, now);
    const rest = topItems.get().filter((x) => x.id !== id);
    const next = item
        ? [...rest, item].sort(
              (a, b) =>
                  Number(!!a.quiet) - Number(!!b.quiet) ||
                  Number(pressing(b)) - Number(pressing(a)) ||
                  b.rank - a.rank ||
                  a.id.localeCompare(b.id),
          )
        : rest;
    topItems.set(next);
    // Also what was new before they did it: a question, now answered
    if (item?.mine && topUnseen.get().includes(id)) {
        topUnseen.set(without(topUnseen.get(), id));
    }
    if (!item) {
        if (old) gone.set(id, { at: now, about: old.about ?? [] });
        // Drawn anew it keeps its moment and its dot
        setTimeout(() => {
            if (!topItems.get().some((x) => x.id === id)) markSeen(id);
        }, SAME_MS);
    } else if (news && !(topOpen.get() && isLooking())) {
        topNews.set([...without(topNews.get(), id), id]);
        if (!item.mine) {
            topUnseen.set([...without(topUnseen.get(), id), id]);
        }
        runNews();
    }
    remember(now);
    if (!next.length) topOpen.set(false);
};
