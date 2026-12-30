/**
 * The draw after a Randomize. It is made once, kept in the room for all phones
 * to show, and the drawn question is asked when the reel has stopped.
 *
 * Record `q:draw-<randomized key>_<client>`: every seeker phone keeps its own,
 * and the earliest one counts, so that nothing is overwritten.
 * Record `q:drawdone-<randomized key>`: the drawn question has been made.
 */
import { computed } from "nanostores";

import {
    addQuestion,
    defaultUnit,
    questions,
    updateQuestionData,
} from "@/lib/context";
import { type Edition, edition, formatDistance } from "@/lib/edition";
import { stageOf } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { weatherField } from "@/lib/weather";
import { isLineQuestion } from "@/maps/lines";
import type { Metric } from "@/maps/weather";

import {
    catalog,
    drawRandom,
    type Entry,
    entryProblem,
    listQuestions,
} from "./catalog";
import { DRAW_MS } from "./drawPick";
import {
    aloneHooks,
    askOf,
    asks,
    dueHooks,
    gameClock,
    gameNow,
    hidesAlone,
    houseRules,
    records,
    replies,
    replyOf,
    sendPhotoAsk,
    sentReplies,
    sizeNow,
    undone,
    writeRecords,
} from "./ledger";
import { type Ask, type DrawMark, isBeforeRound, overlap } from "./model";
import { degreeStep, lengthStart, MINUTE, subjectOf } from "./rules";

export type DrawOption = Pick<
    Entry,
    "subject" | "label" | "name" | "type" | "value" | "distance" | "level"
>;

export interface Draw {
    /** The randomized question, and when the reply was sent. */
    from: number;
    reply: number;
    at: number;
    by: string;
    /** Of the new question. */
    key: number;
    /** What could be drawn, in the order of the menu. */
    options: DrawOption[];
    index: number;
    /** What the seekers must still do before it can be asked. */
    todo?: string;
    /** Time to answer in ms, if only what was left; else the full time. */
    rest?: number;
}

/** A phone which wakes up later than this asks as of now, not of then. */
const LATE_MS = 30_000;

/** The one draw of each randomized question which counts: the one asked, or
 * else the earliest. */
export const draws = computed([records, sentReplies], (all, sent) => {
    const found = new Map<number, Draw>();
    const list = Object.entries(all)
        .filter(([key]) => key.startsWith("q:draw-"))
        .map(([, value]) => value as Draw)
        .sort((a, b) => a.at - b.at || (a.by < b.by ? -1 : 1));
    const asked = (draw: Draw) =>
        (all[`q:drawdone-${draw.from}`] as DrawMark | undefined)?.key ===
        draw.key;
    list.sort((a, b) => Number(asked(b)) - Number(asked(a)));
    for (const draw of list) {
        const reply = sent.find((r) => r.key === draw.from);
        // A reply taken back takes its draw along
        if (reply?.outcome !== "randomize" || reply.at !== draw.reply) continue;
        if (!found.has(draw.from)) found.set(draw.from, draw);
    }
    return found;
});

const newKey = (from: number, subject: string) => {
    let hash = 0;
    for (const char of subject) hash = (hash * 31 + char.charCodeAt(0)) % 997;
    return (from + 0.618034 + (hash + 1) * 1e-6) % 1;
};

const questionOf = (key: number) => questions.get().find((q) => q.key === key);

/** Where a question was asked from. */
const placeOf = (key: number) => {
    const data = questionOf(key)?.data as any;
    return data && { lat: data.lat ?? data.latA, lng: data.lng ?? data.lngA };
};

/**
 * What can take the place of `from`: every open question of the same type, and
 * by the house rules also the randomized one itself.
 */
export const poolFor = (from: number, edition: Edition) => {
    const ask = askOf(from);
    if (!ask) return [];
    const same = houseRules.get().randomizeSame !== false;
    return listQuestions(
        catalog(
            edition,
            sizeNow.get(),
            placeOf(from),
            houseRules.get().photos,
            houseRules.get(),
        ),
        {
            asks: asks.get(),
            replies: replies.get(),
            rules: houseRules.get(),
            now: gameNow(),
        },
    ).filter(
        (x) =>
            x.type === ask.type &&
            x.state.status === "open" &&
            !entryProblem(x, edition) &&
            (same || x.subject !== ask.subject),
    );
};

/** What was left to answer when Randomize was played, at least a minute. */
const restOf = (ask: Ask, playedAt: number) => {
    const paused = overlap(gameClock.get()?.pauses ?? [], ask.at, playedAt);
    const used = playedAt - ask.at - paused;
    return Math.max(MINUTE, Math.round(ask.minutes * MINUTE - used));
};

const todoFor = (from: number, entry: Entry) => {
    const original = questionOf(from);
    // The same question again: all of it is known
    if (!original || subjectOf(original) === entry.subject) return undefined;
    if (entry.type === "thermometer") {
        return `Send the start, then travel ${formatDistance(entry.distance!)}`;
    }
    if (entry.type === "weather" && !weatherField(entry.value as Metric)) {
        return "Load the weather, then submit";
    }
    const line = { id: entry.type, data: { type: entry.value } };
    return isLineQuestion(line) ? "Choose your line, then submit" : undefined;
};

/**
 * For seekers: draws the question which takes the place of `from`. A second
 * call gives the first draw.
 */
export const makeDraw = (from: number, edition: Edition) => {
    const made = draws.get().get(from);
    if (made) return made;
    const reply = replyOf(from);
    const ask = askOf(from);
    if (reply?.outcome !== "randomize" || !ask) return undefined;
    const listed = poolFor(from, edition);
    const entry = drawRandom(ask.type, listed, reply.seed);
    if (!entry && houseRules.get().randomizeSame === false) {
        // Nothing else is left: the old one is there to be answered
        writeRecords({ [`q:reply-${from}`]: null }, { soon: true });
        return "kept" as const;
    }
    if (!entry) {
        // Nothing will come, so nothing has to be waited for
        writeRecords({
            [`q:drawdone-${from}`]: { reply: reply.at } satisfies DrawMark,
        });
        return "none" as const;
    }
    const by = room.get()?.state.clientId ?? "local";
    const todo = todoFor(from, entry);
    const rest =
        houseRules.get().randomizeTime === "rest"
            ? restOf(ask, reply.at)
            : undefined;
    writeRecords(
        {
            [`q:draw-${from}_${by}`]: {
                from,
                reply: reply.at,
                at: Math.round(gameNow()),
                by,
                key: newKey(from, entry.subject),
                options: listed.map(
                    ({
                        subject,
                        label,
                        name,
                        type,
                        value,
                        distance,
                        level,
                    }) => ({
                        distance,
                        level,
                        subject,
                        label,
                        name,
                        type,
                        value,
                    }),
                ),
                index: listed.indexOf(entry),
                ...(todo && { todo }),
                ...(rest !== undefined && { rest }),
            } satisfies Draw,
        },
        { soon: true },
    );
    return draws.get().get(from);
};

/** A map question of the drawn kind, at the place of the old one. */
const addDrawn = (draw: Draw) => {
    const original = questionOf(draw.from)!;
    const { subject, type, value, distance, level } = draw.options[draw.index];
    const old = { ...(original.data as any) };
    for (const field of [
        "submittedAt",
        "color",
        "colorA",
        "colorB",
        "endAtStart",
    ]) {
        delete old[field];
    }
    let data: Record<string, unknown> = old;
    if (subjectOf(original) !== subject) {
        const { lat, lng } = placeOf(draw.from)!;
        if (type === "radius") {
            data = {
                lat,
                lng,
                radius: distance!.value,
                unit: distance!.unit,
            };
        } else if (type === "thermometer") {
            // Where the seekers end up is for them to say
            data = {
                latA: lat,
                lngA: lng,
                latB: lat,
                lngB: lng + 0.02,
                distance,
            };
        } else if (type === "tentacles") {
            data = {
                lat,
                lng,
                locationType: value,
                radius: distance!.value,
                unit: distance!.unit,
            };
        } else if (type === "weather") {
            const field = weatherField(value as Metric);
            data = { lat, lng, metric: value, ...(field && { field }) };
        } else {
            data = {
                lat,
                lng,
                type: value,
                ...degreeStep(value, sizeNow.get()),
                ...(level !== undefined && { cat: { adminLevel: level } }),
                ...lengthStart(value!, houseRules.get()),
            };
        }
    }
    addQuestion({
        id: type,
        key: draw.key,
        data: { ...data, answered: false, drag: true },
    } as any);
};

/** Makes and asks the drawn question, once the reel has stopped. */
const askDrawn = (draw: Draw, now: number) => {
    const reelEnd = draw.at + DRAW_MS;
    const at = Math.round(now - reelEnd > LATE_MS ? now : reelEnd);
    const entry = draw.options[draw.index];
    const photo = entry.type === "photo";
    if (photo) {
        if (!askOf(draw.key)) sendPhotoAsk(draw.key, entry, at);
    } else {
        if (!questionOf(draw.from)) return;
        if (!questionOf(draw.key)) addDrawn(draw);
        const question = questionOf(draw.key)!;
        const asks = !!room.get() || hidesAlone.get();
        if (!draw.todo && asks && stageOf(question) === "draft") {
            updateQuestionData(draw.key, {
                submittedAt: at,
                // Alone nothing is locked, as the hider set the pin
                ...(room.get() && { drag: false }),
            });
        }
    }
    writeRecords(
        {
            [`q:drawdone-${draw.from}`]: {
                reply: draw.reply,
                key: draw.key,
                ...(draw.todo && { draft: true }),
            } satisfies DrawMark,
        },
        { soon: true },
    );
};

/** A reply which was taken back after all: its drawn question goes too. */
const dropCrossed = () => {
    for (const [name, value] of Object.entries(records.get())) {
        if (!name.startsWith("q:drawdone-")) continue;
        const mark = value as DrawMark;
        const from = Number(name.slice("q:drawdone-".length));
        const crossed = undone
            .get()
            .some((u) => u.key === from && u.reply === mark.reply);
        if (!crossed) continue;
        const key = mark.key;
        if (key !== undefined && !replyOf(key)) {
            const question = questionOf(key);
            if (question && stageOf(question) !== "answered") {
                questions.set(questions.get().filter((q) => q.key !== key));
            }
            if (records.get()[`q:ask-${key}`]) {
                writeRecords({ [`q:ask-${key}`]: null });
            }
        }
        writeRecords({ [name]: null });
    }
};

/** For any awake seeker phone, also if the one which drew is closed. */
export const askDue = (now = gameNow()) => {
    dropCrossed();
    for (const draw of draws.get().values()) {
        const mark = records.get()[`q:drawdone-${draw.from}`] as
            | DrawMark
            | undefined;
        if (mark?.reply === draw.reply || now < draw.at + DRAW_MS) continue;
        if (!askOf(draw.from)) continue;
        try {
            askDrawn(draw, now);
        } catch (error) {
            // Nothing else due may stop over this; the seekers ask by hand
            console.error("The drawn question could not be made", error);
            writeRecords({
                [`q:drawdone-${draw.from}`]: {
                    reply: draw.reply,
                } satisfies DrawMark,
            });
        }
    }
};

dueHooks.push(askDue);

/** Where the seekers have no app, the hider's phone draws for them. */
const drawAlone = () => {
    for (const { key, outcome, at } of sentReplies.get()) {
        const ask = askOf(key);
        if (outcome !== "randomize" || !ask) continue;
        if (isBeforeRound(ask, gameClock.get()) || draws.get().has(key)) {
            continue;
        }
        const mark = records.get()[`q:drawdone-${key}`] as DrawMark | undefined;
        if (mark?.reply === at) continue;
        makeDraw(
            key,
            edition.get() ??
                (defaultUnit.get() === "miles" ? "imperial" : "metric"),
        );
    }
};

aloneHooks.push(drawAlone, askDue);
