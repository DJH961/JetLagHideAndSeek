/** Which lines serve one stop, from the timetable or else the map. */
import { atom } from "nanostores";

import type { LineMode } from "@/maps/lines";
import type { ServiceData } from "@/maps/service";

export interface Badge {
    /** As the line's own: "bus 16". */
    id: string;
    ref: string;
    mode: LineMode;
    color?: string;
    school?: boolean;
    /** Not on the chosen day. */
    off?: boolean;
}

/** The timetable has the first three, by their place here. */
const MODES: LineMode[] = ["train", "tram", "bus", "funicular", "ferry"];

/** Trains, trams, buses and the rest, each by number: 2 before 10. */
export const sortBadges = (badges: Badge[]) =>
    [...badges].sort(
        (a, b) =>
            MODES.indexOf(a.mode) - MODES.indexOf(b.mode) ||
            a.ref.localeCompare(b.ref, "en", { numeric: true }),
    );

/** The lines at these stops of the timetable, each once. */
export const stopBadges = (
    data: ServiceData,
    found: number[],
    day: string,
): Badge[] => {
    const { lines, lineSets, lineDays } = data;
    if (!lines || !lineSets || !lineDays) return [];
    const at = data.days.indexOf(day);
    const kind = at < 0 ? -1 : parseInt(lineDays[at], 36);
    const all = new Set<number>();
    const running = new Set<number>();
    for (const index of found) {
        const [union, ...kinds] = data.stops[index][7] ?? [];
        if (union === undefined) continue;
        lineSets[union].forEach((x) => all.add(x));
        lineSets[kinds[kind] ?? union].forEach((x) => running.add(x));
    }
    return sortBadges(
        [...all].map((x) => {
            const [ref, mode, school] = lines[x];
            return {
                id: `${MODES[mode]} ${ref}`,
                ref,
                mode: MODES[mode],
                school: school > 0,
                off: !running.has(x),
            };
        }),
    );
};

/** The timetable's lines in the map's colours; the map's where it has none. */
export const mergeBadges = (timetable: Badge[], map: Badge[]) => {
    if (!timetable.length) return sortBadges(map);
    const colors = new Map(map.map((x) => [x.id, x.color]));
    return timetable.map((x) => ({ ...x, color: colors.get(x.id) }));
};

/** By name, by line number ("16", "bus 16") or by transport ("tram"). */
export const matchesSearch = (
    name: string,
    badges: Badge[],
    search: string,
) => {
    const wanted = search.trim().toLowerCase();
    return (
        !wanted ||
        name.toLowerCase().includes(wanted) ||
        badges.some((x) =>
            [x.ref.toLowerCase(), x.mode, x.id.toLowerCase()].includes(wanted),
        )
    );
};

/** The colour in words below a badge, where it is written. */
type WordOf = (badge: Badge) => string | null;

const widthOf = (badge: Badge, wordOf?: WordOf) =>
    Math.max(
        36,
        14 + 8 * (badge.ref.length + (badge.school ? 7 : 0)),
        6 * (wordOf?.(badge)?.length ?? 0),
    ) + 4;

/** How many badges one row holds, leaving room for "+6". */
export const fitting = (badges: Badge[], width: number, wordOf?: WordOf) => {
    let used = 0;
    const count = badges.findIndex((x) => (used += widthOf(x, wordOf)) > width);
    if (count < 0) return badges.length;
    used = 32;
    const fewer = badges.findIndex((x) => (used += widthOf(x, wordOf)) > width);
    return Math.max(1, fewer);
};

/** The line whose stops are looked at; null for none. */
export const focusedLine = atom<Badge | null>(null);
