/**
 * Rests at fixed times of the day, as part of the house rules. Every phone
 * works them out from the rules and the time, so that they begin and end the
 * same everywhere without anybody doing it. Pure; `public/push-sw.js` has the
 * same rules.
 */
import type { GameClock, HouseRules, Rest, RestCut, Span } from "./model";

const DAY = 24 * 60 * 60_000;
/** A round of more days than this is not known. */
const DAYS = 7;
/** For rests stored without a zone, which were all made for Luxembourg. */
export const REST_ZONE = "Europe/Luxembourg";

const formats = new Map<string, Intl.DateTimeFormat>();
const formatOf = (zone: string) => {
    let format = formats.get(zone);
    if (!format) {
        try {
            format = new Intl.DateTimeFormat("en-GB", {
                timeZone: zone,
                hourCycle: "h23",
                year: "numeric",
                month: "numeric",
                day: "numeric",
                hour: "numeric",
                minute: "numeric",
                second: "numeric",
            });
        } catch {
            return formatOf(REST_ZONE);
        }
        formats.set(zone, format);
    }
    return format;
};

/** The clock on the wall there, as if it were UTC. */
const wallAt = (at: number, zone: string) => {
    const part: Record<string, number> = {};
    for (const { type, value } of formatOf(zone).formatToParts(at)) {
        part[type] = Number(value);
    }
    return Date.UTC(
        part.year,
        part.month - 1,
        part.day,
        part.hour,
        part.minute,
        part.second,
    );
};

/** When the clock on the wall shows this. */
const momentOf = (wall: number, zone: string) => {
    const first = wall - (wallAt(wall, zone) - wall);
    // Again, as summer time may begin or end between the two
    return wall - (wallAt(first, zone) - first);
};

const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const msOf = (time: string) => {
    const found = TIME.exec(time);
    return found ? (Number(found[1]) * 60 + Number(found[2])) * 60_000 : null;
};

export const isRest = (rest: unknown): rest is Rest => {
    const { from, to } = (rest ?? {}) as Partial<Rest>;
    return (
        typeof from === "string" &&
        typeof to === "string" &&
        msOf(from) !== null &&
        msOf(to) !== null &&
        msOf(from) !== msOf(to)
    );
};

const listOf = (rests: unknown): Rest[] =>
    Array.isArray(rests) ? rests.filter(isRest) : [];

export const MAX_RESTS = 6;

/** "12:30 to 13:15". */
export const restText = ({ from, to }: Rest) => `${from} to ${to}`;

/** The planned rests of a round as pauses, those to come as well. */
export const restSpans = (
    clock: Pick<GameClock, "hidingFrom">,
    { rests, restsBefore = [] }: Pick<HouseRules, "rests" | "restsBefore">,
    cuts: RestCut[] = [],
): Span[] => {
    const spans: Span[] = [];
    let since = clock.hidingFrom;
    for (const part of [...restsBefore, { until: Infinity, rests }]) {
        for (const rest of listOf(part.rests)) {
            const zone = rest.zone ?? REST_ZONE;
            const begin = msOf(rest.from)!;
            const length = (msOf(rest.to)! - begin + DAY) % DAY;
            const today =
                Math.floor(wallAt(clock.hidingFrom, zone) / DAY) * DAY;
            for (let day = -1; day <= DAYS; day++) {
                const wall = today + day * DAY + begin;
                const id = momentOf(wall, zone);
                const from = Math.max(id, since);
                const planned = momentOf(wall + length, zone);
                const cut = cuts.find((c) => c.id === id);
                const to = Math.min(
                    part.until,
                    cut ? (cut.to ?? Math.min(cut.at, planned)) : planned,
                );
                if (to <= from) continue;
                spans.push({ from, to, kind: "rest", planned: true, id });
            }
        }
        since = Math.max(since, part.until);
    }
    return spans.sort((a, b) => a.from - b.from);
};

export const withRests = (
    clock: GameClock | null,
    rules: HouseRules,
    cuts: RestCut[],
): GameClock | null => {
    if (!clock || (!rules.rests?.length && !rules.restsBefore?.length)) {
        return clock;
    }
    const spans = restSpans(clock, rules, cuts);
    return spans.length
        ? { ...clock, pauses: [...clock.pauses, ...spans] }
        : clock;
};

/** The house rules with other rests; those of a running round stay known. */
export const changeRests = (
    rules: HouseRules,
    rests: Rest[] | undefined,
    clock: GameClock | null,
    now: number,
): Pick<HouseRules, "rests" | "restsBefore"> => {
    const running = !!clock && clock.foundAt === null;
    const before = running
        ? (rules.restsBefore ?? []).filter((b) => b.until > clock.hidingFrom)
        : [];
    const next = listOf(rests);
    return {
        rests: next.length ? next : undefined,
        restsBefore:
            running && (before.length || rules.rests?.length || next.length)
                ? [...before, { until: now, rests: rules.rests ?? [] }].slice(
                      -20,
                  )
                : undefined,
    };
};

/** Neighbouring spans are one rest to those who take it. */
export const nextRest = (clock: GameClock | null, now: number) =>
    clock?.pauses.find((p) => p.planned && p.from > now);

/* Warnings */

const BEFORE = [15, 5, 1];
const BEFORE_END = [5, 1];

export interface RestNews {
    id: string;
    what: "start" | "end";
    /** When it starts or ends. */
    at: number;
    /** Until then, rounded up: a phone may come back between two warnings. */
    minutes: number;
    /** When the rest is over. */
    until: number;
}

/** What is to be said now about a planned rest; each thing has its own id. */
export const restNews = (clock: GameClock | null, now: number): RestNews[] => {
    if (!clock || clock.foundAt !== null) return [];
    return clock.pauses.flatMap((p): RestNews[] => {
        if (!p.planned || p.to === null) return [];
        const what = p.from > now ? "start" : "end";
        const at = what === "start" ? p.from : p.to;
        const left = at - now;
        const warning = (what === "start" ? BEFORE : BEFORE_END).findLast(
            (m) => left <= m * 60_000,
        );
        return left > 0 && warning
            ? [
                  {
                      id: `rest-${what}-${at}-${warning}`,
                      what,
                      at,
                      minutes: Math.ceil(left / 60_000),
                      until: p.to,
                  },
              ]
            : [];
    });
};

/** When those are due, for the pushes the server sends to a locked phone. */
export const restDues = (clock: GameClock | null, now: number) =>
    !clock || clock.foundAt !== null
        ? []
        : clock.pauses
              .filter((p) => p.planned && p.to !== null)
              .flatMap((p) => [
                  ...BEFORE.map((m) => ({
                      id: `rest-start-${p.from}-${m}`,
                      at: p.from - m * 60_000,
                  })),
                  ...BEFORE_END.map((m) => ({
                      id: `rest-end-${p.to}-${m}`,
                      at: p.to! - m * 60_000,
                  })),
              ])
              .filter((x) => x.at > now)
              .sort((a, b) => a.at - b.at);

/** "13:15" */
export const timeText = (at: number) =>
    new Date(at).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
    });
