/**
 * Notifications on the phone: who is told what, the system notification while
 * the app is in the background, and push for a closed app. `GameNotices.tsx`
 * connects this to the game.
 */
import { persistentAtom } from "@nanostores/persistent";
import { atom } from "nanostores";

import { formatDistance } from "@/lib/edition";
import type { Flag } from "@/lib/game/flags";
import type {
    Ask,
    Curse,
    GameClock,
    Reply,
    Request,
    RestCut,
    Trap,
} from "@/lib/game/model";
import { deadlineOf, isRevealed } from "@/lib/game/model";
import { type RestNews, timeText } from "@/lib/game/rests";

import { getPushKey, subscribePush, unsubscribePush } from "./api";
import type { GameEvent } from "./gameEvents";
import type { NotifyRequest } from "./types";

type Role = "seeker" | "hider";

/* Who is told what */

/** Which sound it makes. */
export type NoticeKind = "question" | "answer" | "curse" | "warning" | "info";

export interface Notice {
    /** Short and whole: "Question 4 answered: Inside". */
    title: string;
    /** The whole sentence, for screen readers. */
    toast: string;
    /** What it is about, also on the lock screen. */
    body: string;
    /** One per event, the same as in `public/push-sw.js`. */
    tag: string;
    kind: NoticeKind;
    /** The system notification stays until dealt with. */
    important: boolean;
}

export const makeNotice = (
    title: string,
    body: string,
    id: string,
    kind: NoticeKind,
    important = true,
): Notice => ({
    title,
    body,
    toast: body ? `${title}. ${body}` : title,
    tag: `jetlag-${id}`,
    kind,
    important,
});

export interface NoticeContext {
    hiding: boolean;
    /** As in `numbering.ts`; null when the question has none. */
    number: number | null;
    photo?: boolean;
    /** The whole question: "Radar 500 m, Gare Centrale". */
    label: string;
    /** For questions on the map which have their answer. */
    answer: string | null;
    reply: Reply | undefined;
    /** Time to answer. */
    minutes?: number;
    /** As from `eventId`. */
    id?: string;
}

const OUTCOMES = {
    veto: "vetoed",
    cannot: "cannot be answered",
    randomize: "randomized",
};

const questionName = (number: number | null | undefined, photo?: boolean) =>
    number ? `Question ${number}${photo ? " (photo)" : ""}` : "Question";

/** Null when this side is not to be told. */
export function curseNotice(
    what: "played" | "done" | "lifted" | "freed",
    name: string,
    hiding: boolean,
    task = "",
    id = `curse-${what}`,
): Notice | null {
    if (hiding !== (what === "done")) return null;
    const title = {
        played: `Curse: ${name}`,
        done: `Seekers are done: ${name}`,
        lifted: `Curse lifted: ${name}`,
        freed: `No longer blocks questions: ${name}`,
    }[what];
    const body = {
        played: task,
        done: "Check it and lift it",
        lifted: "",
        freed: "",
    }[what];
    const important = what === "played" || what === "done";
    return makeNotice(title, body, id, important ? "curse" : "info", important);
}

/** Null when this side is not to be told. */
export function noticeFor(
    type: GameEvent["type"],
    {
        hiding,
        number,
        photo,
        label,
        answer,
        reply,
        minutes,
        id = type,
    }: NoticeContext,
): Notice | null {
    if (type === "curse") return null;
    const forHiders =
        type === "submitted" || type === "minute" || type === "travel";
    if (hiding !== forHiders) return null;
    if (type === "travel") {
        const least = `At least ${label}`;
        return makeNotice("Thermometer started", least, id, "info");
    }
    const name = questionName(number, photo);
    if (type === "submitted") {
        return makeNotice(
            number ? `New question ${number}` : "New question",
            minutes ? `${label}. ${minutes} min to answer` : label,
            id,
            "question",
        );
    }
    if (type === "minute") {
        const title = `1 minute left: ${name}`;
        return makeNotice(title, label, id, "warning");
    }
    if (type === "queued") {
        return makeNotice(`${name} sent`, label, id, "info", false);
    }
    if (reply && reply.outcome !== "answered") {
        const title = `${name} ${OUTCOMES[reply.outcome]}`;
        return makeNotice(title, label, id, "answer");
    }
    const said = answer ?? reply?.label;
    const title = `${name} answered${said ? `: ${said}` : ""}`;
    const by = reply?.entered ? `, entered by ${reply.entered}` : "";
    return makeNotice(title, label + by, id, "answer");
}

/** For hiders: the seekers typed in an answer which came another way. */
export const enteredNotice = (reply: Reply, question: string) =>
    makeNotice(
        `Seekers entered an answer: ${reply.label}`,
        `${question || "Question"}. Confirm or correct it`,
        `entered-${reply.key}-${reply.at}`,
        "question",
    );

/** For seekers: the hiders agree with what was entered. */
export const confirmedNotice = (number: number | undefined, reply: Reply) =>
    makeNotice(
        `${questionName(number)} confirmed: ${reply.label}`,
        "",
        `confirmed-${reply.key}-${reply.at}`,
        "info",
        false,
    );

/**
 * What became of entered answers. `seen` holds the label of each one which
 * waits for the hiders, by question key.
 */
export function checkedEntries(
    records: Record<string, unknown>,
    seen: Record<string, string>,
    now: number,
) {
    const next: Record<string, string> = {};
    const confirmed: Reply[] = [];
    const corrected: Reply[] = [];
    for (const [name, value] of Object.entries(records)) {
        if (!name.startsWith("q:entered-") || !value) continue;
        const { key, label } = value as Reply;
        next[key] = label ?? "";
    }
    for (const [key, label] of Object.entries({ ...seen, ...next })) {
        const own = records[`q:reply-${key}`] as Reply | undefined;
        if (!own) {
            continue;
        }
        if (!isRevealed(own, now)) {
            next[key] = label;
            continue;
        }
        delete next[key];
        // Anything else than an answer has its own notice
        if (own.outcome !== "answered") continue;
        (own.label === label ? confirmed : corrected).push(own);
    }
    return { next, confirmed, corrected };
}

/** For the side which did not take it back; `id` is that of what it undoes. */
export function undoNotice(
    by: Role,
    number: number | undefined,
    id = `undo-${by}`,
): Notice {
    const name = number ? `question ${number}` : "a question";
    const title =
        by === "seeker"
            ? `${name[0].toUpperCase()}${name.slice(1)} was taken back`
            : `The hiders took back their answer to ${name}`;
    return makeNotice(title, "", id, "info", false);
}

/** For seekers: a hider corrected an answer they already had. */
export function correctionNotice(
    number: number | undefined,
    answer: string,
    question = "",
    id = "corrected",
): Notice {
    const title = `${questionName(number)} corrected: ${answer}`;
    return makeNotice(title, question, id, "answer");
}

const requestText = (request: Request) => {
    // Never a word about which zone, or where the hiders are
    if (request.type === "zone") return "The hiders ask to change hiding place";
    if (request.type === "delete") {
        return `${request.back ? "Take back" : "Delete"} ${request.label}?`;
    }
    if (request.type === "block") return "Lost time to make good";
    return request.label;
};

export function requestNotice(request: Request): Notice {
    const id = `request-${request.id}-${request.state}`;
    if (request.type === "delete" && request.short) {
        return makeNotice(
            "Thermometer rejected: too short",
            `${formatDistance({ value: request.short, unit: "meters" })} missing. Travel on from the same start`,
            `${id}-${request.at}`,
            "answer",
        );
    }
    if (request.type === "zone" && request.card) {
        return makeNotice(
            "The hiders played Move",
            "They may change their hiding place",
            id,
            "question",
        );
    }
    const text = requestText(request);
    if (request.state !== "open") {
        const title = request.state === "agreed" ? "Agreed" : "Declined";
        return makeNotice(title, text, id, "info");
    }
    if (request.type === "zone") {
        return makeNotice(text, "Agree or decline", id, "question");
    }
    const side = request.by === "hiders" ? "hiders" : "seekers";
    return makeNotice(`The ${side} ask`, text, id, "question");
}

export const trapNotice = (trap: Trap, sprung: boolean): Notice =>
    sprung
        ? makeNotice(
              `Time trap gone off: ${trap.station.name}`,
              `${trap.gained ?? trap.minutes} min for the hiders`,
              `trap-${trap.id}-sprung`,
              "curse",
          )
        : makeNotice(
              `Time trap at ${trap.station.name}`,
              "Passing through gives the hiders time",
              `trap-${trap.id}-placed`,
              "curse",
          );

/** Somebody of the other side went against the app or the usual order. */
/** Somebody's phone noticed where they are; other flags are what they did. */
const saysWho = (id: string) => (id.startsWith("place-") ? "said by" : "by");

export const flagNotice = (
    { id, at, by, title, detail, key }: Flag,
    label = "",
): Notice =>
    makeNotice(
        title,
        [key === undefined ? "" : label, detail, by && `${saysWho(id)} ${by}`]
            .filter(Boolean)
            .join(", "),
        `flag-${id}-${at}`,
        "warning",
    );

export const roundNotice = (clock: GameClock): Notice =>
    clock.foundAt === null
        ? makeNotice(
              "Round started",
              `Hiding time: ${clock.hidingMinutes} min`,
              `round-${clock.hidingFrom}`,
              "info",
              false,
          )
        : makeNotice(
              clock.stoppedBy === undefined ? "Hiders found" : "Round ended",
              "The round is over",
              `found-${clock.foundAt}`,
              "info",
              false,
          );

const goesOn = "Questions and answers are possible again";

/** Somebody paused the game by hand, or let it go on. Null: neither is new. */
export const pauseNotice = (clock: GameClock, now: number): Notice | null => {
    const pause = clock.pauses?.[clock.pauses.length - 1];
    if (!pause || clock.foundAt !== null) return null;
    const { from, to, by, kind } = pause;
    if (now - (to ?? from) > NEWS_MS) return null;
    if (kind === "move" && to! > now) {
        return makeNotice(
            "The hiders move to another zone",
            `Stay where you are until ${timeText(to!)}, no questions`,
            `pause-${from}`,
            "warning",
        );
    }
    if (to !== null) {
        const id = `pause-${from}-over`;
        return makeNotice("The game goes on", goesOn, id, "warning");
    }
    return makeNotice(
        `${kind === "rest" ? "Rest" : "Game paused"}${by ? `, by ${by}` : ""}`,
        kind === "rest"
            ? "No questions, answers or planning"
            : "No questions or answers",
        `pause-${from}`,
        "warning",
    );
};

/** A planned rest was made longer, ended early or left out. */
export const cutNotice = ({ id, at, by, to }: RestCut): Notice =>
    makeNotice(
        to
            ? `Rest until ${timeText(to)}`
            : at < id
              ? `No rest at ${timeText(id)}`
              : "Rest is over",
        by ? `Changed by ${by}` : "",
        `cut-${id}-${at}`,
        "warning",
    );

/** "Rest in 5 min", "Rest ends in 1 min". */
export const restNotice = ({ id, what, minutes, until }: RestNews): Notice =>
    makeNotice(
        what === "start"
            ? `Rest in ${minutes} min`
            : `Rest ends in ${minutes} min`,
        what === "start"
            ? `Until ${timeText(until)}. Time stands still, no planning`
            : "Then the game goes on",
        id,
        "warning",
    );

/** How long a change in the records is still news. */
export const NEWS_MS = 15 * 60_000;
const REQUEST_NEWS_MS = 30 * 60_000;

/**
 * Requests, traps and the clock, as other phones wrote them. The same rules as
 * in `public/push-sw.js`. Of a record this phone has changed but not sent yet,
 * only what was there before is from another one.
 */
export function recordNews(
    records: Record<
        string,
        { value: unknown; clientId: string; pending?: { base?: unknown } }
    >,
    { role, clientId, now }: { clientId: string; role: Role; now: number },
    labelOf: (key: number) => string = () => "",
): Notice[] {
    const out: Notice[] = [];
    const hiding = role === "hider";
    for (const [key, record] of Object.entries(records)) {
        const { pending } = record;
        const value = (pending ? pending.base : record.value) as any;
        if (!value || record.clientId === clientId) continue;
        if (key.startsWith("q:request-")) {
            const mine = (value.by === "hiders") === hiding;
            // Asked by the others, or my side's request now settled
            if (
                value.short || value.card
                    ? mine
                    : mine === (value.state === "open")
            ) {
                continue;
            }
            if (now - value.at > REQUEST_NEWS_MS) continue;
            out.push(requestNotice(value));
        } else if (key.startsWith("q:entered-")) {
            const own = records[`q:reply-${value.key}`]?.value;
            if (hiding && !own && now - value.revealAt <= NEWS_MS) {
                out.push(enteredNotice(value, labelOf(value.key)));
            }
        } else if (key.startsWith("q:trap-")) {
            if (value.sprungAt !== undefined) {
                if (now - value.sprungAt <= NEWS_MS) {
                    out.push(trapNotice(value, true));
                }
            } else if (!hiding && now - value.at <= NEWS_MS) {
                out.push(trapNotice(value, false));
            }
        } else if (key === "q:game") {
            const at = value.foundAt ?? value.hidingFrom;
            if (now - at <= NEWS_MS) out.push(roundNotice(value));
            const pause = pauseNotice(value, now);
            if (pause) out.push(pause);
        } else if (key.startsWith("q:curse-")) {
            const shot = shotNotice(value, hiding, now);
            if (shot) out.push(shot);
            out.push(...curseNews(value, hiding, now));
        } else if (key.startsWith("q:cut-")) {
            if (now - value.at <= NEWS_MS) out.push(cutNotice(value));
        } else if (key.startsWith("q:flag-")) {
            const mine = (value.side === "hiders") === hiding;
            if (
                (!mine || value.all) &&
                value.at <= now &&
                now - value.at <= NEWS_MS
            ) {
                out.push(flagNotice(value, labelOf(value.key)));
            }
        }
    }
    return out;
}

/** For a Long Shot: the guess to the hiders, the verdict to the seekers. */
export const shotNotice = (
    { id, name, at, liftedAt, shot }: Curse,
    hiding: boolean,
    now: number,
): Notice | null => {
    if (!shot) return null;
    const { guess, verdict } = shot;
    if (guess && now - guess.at > NEWS_MS) return null;
    if (hiding) {
        return guess && !verdict
            ? makeNotice(
                  `The seekers guess: ${guess.name}`,
                  "Open the app, it judges the guess",
                  `curse-${id}-guess`,
                  "curse",
              )
            : null;
    }
    if (verdict === "wrong") {
        return makeNotice(
            `Wrong guess: ${guess?.name}`,
            "You are frozen. Stay where you are",
            `curse-${id}-wrong`,
            "warning",
        );
    }
    const left = at + shot.guessMinutes * 60_000 - now;
    return !guess && !liftedAt && left > 0 && left <= 60_000
        ? makeNotice(
              "1 minute left to guess",
              name,
              `curse-${id}-minute`,
              "warning",
          )
        : null;
};

/** For everybody: a curse was failed, or a passenger uses the app again. */
export const curseNews = (
    { id, name, failed, passenger }: Curse,
    hiding: boolean,
    now: number,
): Notice[] => {
    const out: Notice[] = [];
    if (failed && now - failed.at <= NEWS_MS) {
        out.push(
            makeNotice(
                `Failed: ${name}`,
                `${hiding ? "You get" : "The hiders get"} ${failed.minutes} min. Said by ${failed.by || `the ${failed.side}`}`,
                `curse-${id}-failed${failed.at}`,
                "curse",
            ),
        );
    }
    if (passenger?.leftAt && now - passenger.leftAt <= NEWS_MS) {
        out.push(
            makeNotice(
                `${passenger.name} uses the app again`,
                `Emergency, ${name}`,
                `curse-${id}-left`,
                "warning",
            ),
        );
    }
    return out;
};

/** Whether an event is too old to be news, as after joining a room. */
export const isStale = (
    type: GameEvent["type"],
    ask: Ask | undefined,
    reply: Reply | undefined,
    now: number,
) => {
    if (type === "submitted") {
        return !!reply || (!!ask?.at && now - ask.at > 30 * 60_000);
    }
    return type === "answered" && !!reply && now - reply.revealAt > 15 * 60_000;
};

/** One notice per thing, however often the event comes. */
export const eventId = (
    event: GameEvent,
    ask: Ask | undefined,
    reply: Reply | undefined,
) =>
    event.type === "curse"
        ? `curse-${event.id}-${event.what}`
        : `${event.type}-${event.key}-${
              event.type === "answered" ? (reply?.at ?? "") : (ask?.at ?? "")
          }`;

/** Replies the seekers may now see; `seen` collects those already handled. */
export function revealedNews(
    replies: Reply[],
    seen: Set<string>,
    now: number,
): Reply[] {
    return replies.filter((reply) => {
        const id = `${reply.key}-${reply.at}`;
        if (seen.has(id) || !isRevealed(reply, now)) return false;
        seen.add(id);
        return true;
    });
}

/**
 * Answers which are not what the seekers saw before. `known` holds the label
 * last seen of each reply; a corrected one keeps its time.
 */
export function correctedAnswers(
    replies: Reply[],
    known: Record<string, string>,
    now: number,
) {
    const next: Record<string, string> = {};
    const news: Reply[] = [];
    for (const reply of replies) {
        const { key, at, outcome, label } = reply;
        if (outcome !== "answered" || !label || !isRevealed(reply, now)) {
            continue;
        }
        const id = `${key}-${at}`;
        next[id] = label;
        if (known[id] !== undefined && known[id] !== label) news.push(reply);
    }
    return { next, news };
}

/** Open questions with less than a minute left, each once. */
export function minuteWarnings(
    asks: Ask[],
    replies: Reply[],
    clock: GameClock | null,
    now: number,
    warned: Set<string>,
): Ask[] {
    const replied = new Set(replies.map((r) => r.key));
    return asks.filter((ask) => {
        if (!ask.at || replied.has(ask.key)) return false;
        const left = deadlineOf(ask, clock) - now;
        const id = `${ask.key}-${ask.at}`;
        if (left <= 0 || left > 60_000 || warned.has(id)) return false;
        warned.add(id);
        return true;
    });
}

/* What this phone tells the others through the server */

export interface SentRecord {
    value: unknown;
    clientId: string;
    pending?: unknown;
}

/**
 * The notices due for the records of this phone which the server has just
 * accepted. `told` collects what was said already.
 */
export function ownSends(
    before: Record<string, SentRecord>,
    after: Record<string, SentRecord>,
    {
        clientId,
        role,
        now,
    }: {
        clientId: string;
        role: Role;
        now: number;
    },
    told: Set<string>,
): NotifyRequest[] {
    const out: NotifyRequest[] = [];
    const once = (id: string, to: Role, at?: number) => {
        if (told.has(id)) return;
        told.add(id);
        out.push({ to, from: clientId, ...(at === undefined ? {} : { at }) });
    };
    const callOff = (key: string) =>
        out.push({
            to: "hider",
            from: clientId,
            id: minuteId(key),
            cancel: true,
        });
    for (const [key, record] of Object.entries(after)) {
        const was = before[key];
        if (!was?.pending || record.pending || record.clientId !== clientId) {
            continue;
        }
        const value = record.value as any;
        const reply = /^q:reply-(.+)$/.exec(key);
        if (reply) {
            if (role !== "hider") continue;
            if (value !== null) callOff(reply[1]);
            if (value === null) {
                out.push({
                    to: "seeker",
                    from: clientId,
                    id: `reply-${reply[1]}`,
                    cancel: true,
                });
                continue;
            }
            // Confirming the cards changes the record, but not the reply
            const id = `reply-${reply[1]}-${value.at}`;
            const later = value.revealAt > now ? value.revealAt : undefined;
            // A corrected answer is news of its own
            const said = `${id}-${value.label ?? ""}`;
            if (told.has(id) && later === undefined) {
                once(said, "seeker");
            } else {
                told.add(said);
                once(id, "seeker", later);
                // Named, so that nothing else replaces the waiting one
                const last = out[out.length - 1];
                if (later && last?.at === later) last.id = `reply-${reply[1]}`;
            }
        } else if (value === null) {
            continue;
        } else if (key.startsWith("q:entered-")) {
            if (role === "seeker") once(`${key}-${value.at}`, "hider");
        } else if (key.startsWith("q:request-")) {
            const asker: Role = value.by === "hiders" ? "hider" : "seeker";
            if (value.short) {
                if (asker === role) once(`${key}-short-${value.at}`, "seeker");
            } else if (value.state === "open") {
                const other = asker === "hider" ? "seeker" : "hider";
                if (asker === role) once(`${key}-open-${value.at}`, other);
            } else if (asker !== role) {
                once(`${key}-${value.state}-${value.at}`, asker);
            }
        } else if (key.startsWith("q:trap-")) {
            if (value.sprungAt !== undefined) {
                const other = role === "hider" ? "seeker" : "hider";
                if (now - value.sprungAt < 15 * 60_000) {
                    once(`${key}-sprung`, other);
                }
            } else if (role === "hider" && now - value.at < 15 * 60_000) {
                once(`${key}-placed`, "seeker");
            }
        } else if (key === "q:game" || key.startsWith("q:cut-")) {
            const notice =
                key === "q:game"
                    ? pauseNotice(value, now)
                    : now - value.at <= NEWS_MS
                      ? cutNotice(value)
                      : null;
            if (!notice || told.has(notice.tag)) continue;
            told.add(notice.tag);
            for (const to of ["hider", "seeker"] as const) {
                out.push({ to, from: clientId });
            }
        } else if (key.startsWith("q:flag-")) {
            const other = value.side === "hiders" ? "seeker" : "hider";
            const id = `${key}-${value.at}`;
            const own = value.side === "hiders" ? "hider" : "seeker";
            if (value.all && !told.has(id))
                out.push({ to: own, from: clientId });
            once(id, other, value.at > now ? value.at : undefined);
        } else if (key.startsWith("q:travel-")) {
            if (role === "seeker") once(`${key}-${value.at}`, "hider");
        } else if (key.startsWith("q:curse-")) {
            const recent = (at: number) => now - at < 15 * 60_000;
            const { shot, failed, passenger } = value as Curse;
            const bothSides = (id: string) => {
                if (told.has(id)) return;
                told.add(id);
                for (const to of ["hider", "seeker"] as const) {
                    out.push({ to, from: clientId });
                }
            };
            if (failed && recent(failed.at)) {
                bothSides(`${key}-failed-${failed.at}`);
            }
            if (passenger?.leftAt && recent(passenger.leftAt)) {
                bothSides(`${key}-left`);
            }
            if (shot && role === "seeker" && shot.guess && !shot.verdict) {
                once(`${key}-guess`, "hider");
            }
            if (shot && role === "hider" && !value.liftedAt) {
                if (shot.verdict) once(`${key}-verdict`, "seeker");
                const id = `${key.slice(2)}-minute`;
                const due = value.at + (shot.guessMinutes - 1) * 60_000 + 2000;
                if (!shot.guess && due > now && !told.has(id)) {
                    told.add(id);
                    out.push({ to: "seeker", from: clientId, at: due, id });
                }
            }
            if (role === "seeker") {
                if (value.doneAt && !value.liftedAt && recent(value.doneAt)) {
                    once(`${key}-done-${value.doneAt}`, "hider");
                }
            } else if (value.liftedAt) {
                if (failed?.at !== value.liftedAt && recent(value.liftedAt)) {
                    once(`${key}-lifted`, "seeker");
                }
            } else if (value.freedAt) {
                if (recent(value.freedAt)) once(`${key}-freed`, "seeker");
            } else if (!value.doneAt && recent(value.at)) {
                once(`${key}-played`, "seeker");
            }
        } else if (key.startsWith("q:ask-")) {
            if (role !== "seeker") continue;
            once(`${key}-${value.at}`, "hider");
        } else if (/^q:-?[\d.e+-]+$/.test(key)) {
            const data = value.data ?? {};
            if (data.submittedAt === undefined) {
                const old = (was.value as any)?.data?.submittedAt;
                if (role === "seeker" && old !== undefined) {
                    callOff(key.slice(2));
                }
                continue;
            }
            const id = `${key}-${data.submittedAt}`;
            // Taking a crossed answer off again is not asking
            const undo = after[`q:undo-${key.slice(2)}`]?.value as any;
            if (
                role === "seeker" &&
                data.answered === false &&
                undo?.asked !== data.submittedAt
            ) {
                once(id, "hider");
            }
            // With a reply record, that one has told the seekers
            const replied = after[`q:reply-${key.slice(2)}`]?.value;
            if (role === "hider" && data.answered !== false && !replied) {
                once(`answer-${id}`, "seeker");
            }
        }
    }
    // A notice at once drops the server's delayed one: put it back
    if (out.some((n) => n.to === "seeker" && !n.at && !n.cancel)) {
        for (const [key, { value, clientId: by }] of Object.entries(after)) {
            if (role !== "hider" || by !== clientId) continue;
            if (!key.startsWith("q:reply-")) continue;
            const at = (value as Reply | null)?.revealAt;
            if (at && at > now) {
                const id = `reply-${key.slice("q:reply-".length)}`;
                out.push({ to: "seeker", from: clientId, at, id });
            }
        }
    }
    return out;
}

/* The last minute */

const minuteId = (key: number | string) => `minute-${key}`;

/**
 * The pushes for "1 minute left" which the asking phone leaves with the server,
 * so that they reach a locked phone. `scheduled` holds when each is due; `open`
 * the questions without a reply, with their deadline. Moved deadlines are set
 * again, and what is no longer open or has no deadline is called off.
 */
export function planMinutes(
    scheduled: Record<string, number>,
    open: { key: number; deadline: number; mine: boolean }[],
    { clientId, now }: { clientId: string; now: number },
) {
    const next: Record<string, number> = {};
    const send: NotifyRequest[] = [];
    for (const { key, deadline, mine } of open) {
        if (!mine && !(key in scheduled)) continue;
        const due = Math.round(deadline - 60_000);
        if (!Number.isFinite(due)) continue;
        if (scheduled[key] === due) next[key] = due;
        else if (due > now) {
            next[key] = due;
            send.push({
                to: "hider",
                from: clientId,
                at: due,
                id: minuteId(key),
            });
        }
    }
    for (const [key, due] of Object.entries(scheduled)) {
        // One which was due has gone out
        if (key in next || due <= now) continue;
        send.push({
            to: "hider",
            from: clientId,
            id: minuteId(key),
            cancel: true,
        });
    }
    return { next, send };
}

/* Planned rests */

/** The server takes a notice at most an hour ahead. */
const AHEAD_MS = 55 * 60_000;

/**
 * The warnings before a planned rest starts and ends, left with the server for
 * both sides by every phone which is awake: with the same id one replaces the
 * other, so each phone is told once. `scheduled` as for `planMinutes`.
 */
export function planRests(
    scheduled: Record<string, number>,
    dues: { id: string; at: number }[],
    { clientId, now }: { clientId: string; now: number },
) {
    // Under another name, as the sender is left out
    const from = `rest-${clientId}`.slice(0, 64);
    const both = (rest: Partial<NotifyRequest>): NotifyRequest[] =>
        (["hider", "seeker"] as const).map((to) => ({ to, from, ...rest }));
    // Not all phones in the same second
    const wait =
        ([...clientId].reduce((n, c) => n + c.charCodeAt(0), 0) % 60) * 1000;
    const next: Record<string, number> = {};
    const send: NotifyRequest[] = [];
    for (const { id, at } of dues) {
        if (id in scheduled) next[id] = at;
        else if (at - now <= AHEAD_MS - wait) {
            next[id] = at;
            send.push(...both({ at: Math.round(at), id }));
        }
    }
    for (const [id, at] of Object.entries(scheduled)) {
        if (!(id in next) && at > now) send.push(...both({ id, cancel: true }));
    }
    return { next, send };
}

/* The end of the hiding time */

/**
 * Leaves a push for this phone alone, so that it is told while the app is
 * closed. Every hider's phone does it, with or without a station, so that the
 * server learns nothing from it but the time. The words are put together by
 * the service worker. `scheduled` as for `planMinutes`.
 */
export function planHideEnd(
    scheduled: Record<string, number>,
    due: number | null,
    { clientId, now }: { clientId: string; now: number },
) {
    const id = `hide-${clientId}`.slice(0, 64);
    const body = { to: "hider" as const, from: id, id, only: clientId };
    const waits = scheduled[id];
    if (due !== null && due - now <= AHEAD_MS) {
        return {
            next: { [id]: due },
            send: waits === due ? [] : [{ ...body, at: due } as NotifyRequest],
        };
    }
    const send: NotifyRequest[] =
        waits > now ? [{ ...body, cancel: true }] : [];
    return { next: {} as Record<string, number>, send };
}

/** Told `minutes` before the end; `at` names it. */
export const hideEndNotice = (station: boolean, minutes: number, at: number) =>
    makeNotice(
        station ? "Be in your zone" : "Pick your station",
        `Hiding time ends in ${minutes} min`,
        `hide-${at}`,
        "warning",
    );

/* This phone */

export const notifyOn = persistentAtom<boolean>("notifyOn", false, {
    encode: JSON.stringify,
    decode: JSON.parse,
});

export type NotifyState = "unsupported" | "install" | "blocked" | "off" | "on";

export const notifyState = atom<NotifyState>("off");

/** Whether the server can reach this phone while the app is closed. */
export const pushState = atom<"unknown" | "push" | "none">("unknown");

export const isIos = () =>
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

const isInstalled = () =>
    (navigator as { standalone?: boolean }).standalone === true ||
    window.matchMedia?.("(display-mode: standalone)").matches;

export function refreshNotifyState() {
    if (typeof window === "undefined") return;
    notifyState.set(
        isIos() && !isInstalled()
            ? "install"
            : !("Notification" in window) || !("serviceWorker" in navigator)
              ? "unsupported"
              : Notification.permission === "denied"
                ? "blocked"
                : Notification.permission === "granted" && notifyOn.get()
                  ? "on"
                  : "off",
    );
}

export const shouldShowSystem = (
    state: NotifyState,
    visible: boolean,
    focused = true,
) => state === "on" && (!visible || !focused);

/** Waits for a worker that is just starting, as on the first visit. */
const registration = async () => {
    if (typeof navigator === "undefined" || !navigator.serviceWorker) return;
    const found = await navigator.serviceWorker.getRegistration();
    if (found?.active) return found;
    return Promise.race([
        navigator.serviceWorker.ready,
        new Promise<undefined>((done) => setTimeout(done, 10_000)),
    ]);
};

/** The rhythm tells what it is; the same in `public/push-sw.js`. */
export const VIBRATIONS: Record<NoticeKind, number[]> = {
    question: [200, 80, 200, 80, 500],
    answer: [120, 60, 700],
    curse: [600, 120, 600],
    warning: [90, 60, 90, 60, 90, 240, 90, 60, 90, 60, 90],
    info: [80],
};

type Shown = Pick<Notice, "body" | "tag"> & Partial<Notice>;

const show = async (
    { title, body, tag, kind, important = true }: Shown,
    key: number | null,
    vibrate: boolean,
) => {
    const worker = await registration();
    if (!worker) return false;
    const old = await worker.getNotifications({ tag });
    await worker.showNotification(title ?? "Hide and Seek", {
        body,
        tag,
        // Not twice when push was here first
        renotify: !old.some((n) => n.data?.push),
        requireInteraction: important,
        silent: false,
        ...(vibrate && {
            vibrate:
                VIBRATIONS[
                    kind ?? (tag === "jetlag-endgame" ? "warning" : "info")
                ],
        }),
        actions: [{ action: "open", title: "Open" }],
        icon: `${worker.scope}icon-192.png`,
        badge: `${worker.scope}badge-96.png`,
        data: { key, at: Date.now() },
    } as NotificationOptions);
    return true;
};

/**
 * A system notification, while the app is not on screen or not in use.
 * `force` shows it all the same, for the test.
 */
export async function showSystemNotice(
    notice: Shown,
    key: number | null,
    {
        force = false,
        vibrate = true,
    }: { force?: boolean; vibrate?: boolean } = {},
) {
    refreshNotifyState();
    const state = notifyState.get();
    const visible = document.visibilityState === "visible";
    const focused = document.hasFocus?.() ?? true;
    const wanted = force
        ? state === "on"
        : shouldShowSystem(state, visible, focused);
    if (!wanted) return true;
    return show(notice, key, vibrate).catch(() => false);
}

export async function clearNotices() {
    const worker = await registration();
    const shown = (await worker?.getNotifications()) ?? [];
    shown.filter((n) => n.tag.startsWith("jetlag-")).forEach((n) => n.close());
}

/* Push */

export interface PushMember {
    room: string;
    clientId: string;
    role: Role;
}

const registered = persistentAtom<PushMember | null>("pushMember", null, {
    encode: JSON.stringify,
    decode: JSON.parse,
});

const noPush = (error: unknown) => {
    const status = (error as { status?: number })?.status;
    return status === 404 || status === 501;
};

let publicKey: string | null = null;

/** Asked early, as iOS wants to subscribe right after the tap. */
export async function findPush() {
    try {
        publicKey ??= await getPushKey();
        pushState.set("push");
    } catch (error) {
        if (noPush(error)) pushState.set("none");
    }
}

const rememberRole = async (role: Role) => {
    const worker = await registration();
    if (!worker || typeof caches === "undefined") return;
    const cache = await caches.open("jetlag-push");
    await cache.put(new URL("push-role", worker.scope), new Response(role));
};

const keyBytes = (key: string) =>
    Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
        c.charCodeAt(0),
    );

const subscription = async (key: string) => {
    const worker = await registration();
    if (!worker?.pushManager) return null;
    const wanted = keyBytes(key);
    const old = await worker.pushManager.getSubscription();
    const used = old?.options.applicationServerKey;
    if (old && used && new Uint8Array(used).join() === wanted.join()) {
        return old;
    }
    await old?.unsubscribe();
    return worker.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: wanted,
    });
};

/** Takes this phone off the server, as after leaving or turning off. */
const forget = async () => {
    const old = registered.get();
    if (!old) return;
    registered.set(null);
    // Ends the push even when the server can't be told now
    const worker = await registration();
    await (await worker?.pushManager?.getSubscription())?.unsubscribe();
    await unsubscribePush(old.room, old.clientId).catch(() => {});
};

const apply = async (member: PushMember | null) => {
    refreshNotifyState();
    if (!member || notifyState.get() !== "on") return forget();
    const old = registered.get();
    if (old && old.room !== member.room) await forget();
    await findPush();
    if (!publicKey) return;
    const made = await subscription(publicKey);
    if (!made) return;
    await rememberRole(member.role);
    await subscribePush(member.room, {
        clientId: member.clientId,
        role: member.role,
        subscription: { endpoint: made.endpoint },
    });
    registered.set(member);
    pushState.set("push");
};

let queue: Promise<void> = Promise.resolve();

/** Brings the server up to date; `member` is null outside of a room. */
export const syncPush = (member: PushMember | null) => {
    queue = queue
        .then(() => apply(member))
        .catch((error) => {
            // An old or unprepared server: notices while open still work
            if (noPush(error)) pushState.set("none");
        });
    return queue;
};

export async function turnOnNotifications() {
    if ((await Notification.requestPermission()) === "granted") {
        notifyOn.set(true);
    }
    refreshNotifyState();
}

export function turnOffNotifications() {
    notifyOn.set(false);
    refreshNotifyState();
}
