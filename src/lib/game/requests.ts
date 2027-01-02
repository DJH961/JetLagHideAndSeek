/**
 * What one side asks of the other in a room, and what happens once they agree:
 * deleting a question, or putting right a block that should have ended.
 */
import { computed } from "nanostores";

import { disabledStations, questions } from "@/lib/context";
import { stageOf } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";

import { changeHouseRules, mySide, setAnswerTimes } from "./clock";
import { liftBlocking } from "./curses";
import {
    askOf,
    asks,
    dropPhotoDraft,
    gameClock,
    gameNow,
    hold,
    isLocked,
    isOfCurse,
    isPhotoKey,
    photoAsDraft,
    photoDrafts,
    queue,
    records,
    replyOf,
    requests,
    solo,
    travels,
    waiting,
    writeRecords,
} from "./ledger";
import {
    clockToKeep,
    deadlineOf,
    type GameClock,
    type HouseRules,
    overlap,
    pauseAt,
    type Penalty,
    type Request,
    type RestCut,
    seekingFrom,
    type SetupChange,
    type Span,
} from "./model";
import { MINUTE } from "./rules";
import { applySetup } from "./setupChange";

const soon = { soon: true };
const stamp = () => Math.round(gameNow());
/** Two phones may ask within the same millisecond. */
const suffix = () => Math.random().toString(36).slice(2, 6);
type BlockRequest = Extract<Request, { type: "block" }>;

const write = (request: Request, more: Record<string, unknown> = {}) => {
    writeRecords({ ...more, [`q:request-${request.id}`]: request }, soon);
    // Nobody is there to agree
    if (request.state === "open" && isAlone()) agreeRequest(request.id);
};

/** Whether the other side has no working phone, so that this one decides. */
export const isAlone = () => {
    const absent = solo.get()?.absent;
    return !!absent && absent !== mySide();
};

const removeQuestion = (key: number) =>
    questions.set(questions.get().filter((q) => q.key !== key));

/** The records of a photo question, which has no question on the map. */
const photoRecords = (key: number) =>
    isPhotoKey(key)
        ? {
              [`q:ask-${key}`]: null,
              ...(replyOf(key) ? { [`q:reply-${key}`]: null } : {}),
          }
        : {};

/** Whether a question can go without the other side: only drafts in a room. */
export const canDeleteAlone = (key: number) => {
    if (!room.get()) return true;
    const question = questions.get().find((q) => q.key === key);
    return !!question && stageOf(question) === "draft";
};

/** Deletes a question, or asks the other side whether it may go. */
export const deleteQuestion = (key: number): "deleted" | "asked" => {
    if (canDeleteAlone(key)) {
        removeQuestion(key);
        // Nothing is left to agree to, such as after taking it back
        writeRecords(
            { ...photoRecords(key), [`q:request-delete-${key}`]: null },
            soon,
        );
        return "deleted";
    }
    write({
        id: `delete-${key}`,
        type: "delete",
        key,
        label: askOf(key)?.label ?? "Question",
        by: mySide(),
        at: stamp(),
        state: "open",
    });
    return "asked";
};

/** Asks whether a question without an answer may become a draft again. */
export const askToTakeBack = (key: number) =>
    write({
        id: `back-${key}`,
        type: "delete",
        back: true,
        key,
        label: askOf(key)?.label ?? "Question",
        by: mySide(),
        at: stamp(),
        state: "open",
    });

/**
 * What goes with "Delete all": alone every question, in a room only drafts. A
 * thermometer under way is no draft any more: the hiders were told of it.
 */
export const erasable = computed(
    [questions, asks, photoDrafts, travels, room],
    (all, asked, drafts, under, session) => {
        const told = new Set(under.map((t) => t.key));
        return [
            ...new Set([
                ...all
                    .filter(
                        (q) =>
                            !isOfCurse(q) &&
                            (!session ||
                                (stageOf(q) === "draft" && !told.has(q.key))),
                    )
                    .map((q) => q.key),
                ...drafts.map((d) => d.key),
                ...(session
                    ? []
                    : asked
                          .filter((a) => a.type === "photo")
                          .map((a) => a.key)),
            ]),
        ];
    },
);

export const eraseQuestions = () => {
    const keys = new Set(erasable.get());
    const known = records.get();
    const changes: Record<string, null> = {};
    for (const key of keys) {
        Object.assign(changes, photoRecords(key));
        for (const kind of ["travel", "wait", "request-delete"]) {
            const name = `q:${kind}-${key}`;
            if (known[name]) changes[name] = null;
        }
    }
    if (Object.keys(changes).length) writeRecords(changes, soon);
    photoDrafts
        .get()
        .filter((d) => keys.has(d.key))
        .forEach((d) => dropPhotoDraft(d.key));
    questions.set(questions.get().filter((q) => !keys.has(q.key)));
};

/** For a new game area. In a room, what was asked stays. */
export const clearQuestions = () => {
    const gone = travels.get().filter((t) => canDeleteAlone(t.key));
    if (gone.length) {
        writeRecords(
            Object.fromEntries(gone.map((t) => [`q:travel-${t.key}`, null])),
            soon,
        );
    }
    photoDrafts.get().forEach((d) => dropPhotoDraft(d.key));
    questions.set(questions.get().filter((q) => !canDeleteAlone(q.key)));
};

type Report = Pick<
    BlockRequest,
    "why" | "since" | "lost" | "key" | "minutes" | "open"
>;

const blockRequest = (report: Report): BlockRequest => {
    const { why } = report;
    const clock = gameClock.get();
    const open = report.open === undefined ? undefined : askOf(report.open);
    const deadline = open ? deadlineOf(open, clock) : null;
    const until = why === "hold" ? hold.get()?.until : deadline;
    // Nothing was lost before what blocks had begun
    const begun = {
        hold: hold.get()?.from,
        hiding: clock?.hidingFrom,
        paused: pauseAt(clock, gameNow())?.from,
        waiting: open?.at,
    }[why];
    return {
        ...report,
        since: Math.max(report.since, begun ?? report.since),
        id: `block-${why}-${stamp()}`,
        type: "block",
        label: why === "hold" ? (hold.get()?.label ?? "Curse") : "",
        until: until && Number.isFinite(until) ? until : null,
        by: mySide(),
        at: stamp(),
        state: "open",
    };
};

/** Says that a block should have ended at `since`. */
export const reportBlock = (report: Report) => {
    const request = blockRequest(report);
    if (room.get()) write(request);
    else agreeBlock(request);
};

const PENALTY: Record<BlockRequest["why"], string> = {
    hold: "Curse lifted late in the app",
    hiding: "Hiding time ended late in the app",
    paused: "Pause ended late in the app",
    waiting: "Answer entered late in the app",
};

/** The pause which was on when it was reported. */
const reportedPause = (clock: GameClock | null, at: number) =>
    clock?.pauses.find((p) => p.from <= at && (p.to ?? Infinity) >= at);

/** A curse played after the report is another one. */
const reportedHold = (at: number) => {
    const current = hold.get();
    return current && current.from <= at ? current : null;
};

/** Until when the seekers were kept from asking without a reason. */
const lostUntil = (request: BlockRequest, now: number) => {
    const clock = gameClock.get();
    const { why, at, until, open } = request;
    let end: number;
    if (why === "hold") {
        const current = reportedHold(at);
        // Lifted by hand: when is unknown, so up to the report
        end = current ? (current.until ?? now) : Math.min(at, until ?? at);
    } else if (why === "hiding") {
        end = clock ? seekingFrom(clock) : at;
    } else if (why === "paused") {
        const pause = reportedPause(clock, at);
        end = pause ? (pause.to ?? now) : at;
    } else {
        const reply = open === undefined ? undefined : replyOf(open);
        end = Math.min(until ?? now, reply?.at ?? now);
    }
    return Math.min(now, end, clock?.foundAt ?? now);
};

/**
 * How the lost minutes are made good. `waits`: whether the question can still
 * get less time to be answered.
 */
export const makeGood = (
    request: BlockRequest,
    now = gameNow(),
    waits = [queue.get(), ...waiting.get()].some(
        (x) => x?.key === request.key,
    ) && !askOf(request.key),
) => {
    const clock = gameClock.get();
    const { why, since, at, key } = request;
    const reported = why === "paused" ? reportedPause(clock, at) : undefined;
    // Paused time never counted, and nothing is made good twice
    const counted: Span[] = [
        ...(clock?.pauses.filter((p) => p !== reported) ?? []),
        ...requests
            .get()
            .flatMap((r) =>
                r.type === "block" && r.state === "agreed" && r.to
                    ? [{ from: r.since, to: r.to }]
                    : [],
            ),
    ];
    const end = lostUntil(request, now);
    const lost = Math.max(
        0,
        Math.round((end - since - overlap(counted, since, end)) / MINUTE),
    );
    const before =
        (records.get()[`q:short-${key}`] as { minutes: number } | undefined)
            ?.minutes ?? 0;
    // At least one minute is left to answer
    const shorter =
        request.lost === "answer" && waits
            ? Math.max(0, Math.min(lost, request.minutes - 1 - before))
            : 0;
    return { shorter, off: lost - shorter, before, end };
};

/** What `makeGood` will do with a report, before it is sent. */
export const previewBlock = (report: Report, now = gameNow()) =>
    makeGood(blockRequest(report), now, true);

const agreeBlock = (request: BlockRequest) => {
    const now = stamp();
    const { shorter, off, before, end } = makeGood(request, now);
    const clock = gameClock.get();
    const { why, since, at, key } = request;
    const changes: Record<string, unknown> = {};
    if (shorter > 0) {
        changes[`q:short-${key}`] = { key, minutes: before + shorter };
    }
    if (why === "hold") Object.assign(changes, liftBlocking(at));
    // Also when it ended meanwhile: hidden time counts from `since`, and the
    // deduction takes that time off again
    if (why === "hiding" && clock && since < seekingFrom(clock)) {
        changes["q:game"] = clockToKeep({
            ...clock,
            seekFrom: Math.max(clock.hidingFrom, since),
        });
    }
    const pause = why === "paused" ? reportedPause(clock, at) : undefined;
    if (pause?.planned) {
        const id = pause.id!;
        changes[`q:cut-${id}`] = {
            id,
            at: Math.max(pause.from, since),
            by: "",
        } satisfies RestCut;
    } else if (pause) {
        changes["q:game"] = clockToKeep({
            ...clock!,
            pauses: clock!.pauses.map((p) =>
                p === pause ? { ...p, to: Math.max(p.from, since) } : p,
            ),
        });
    }
    if (off > 0 && clock) {
        changes[`q:penalty-${request.id}`] = {
            id: request.id,
            minutes: off,
            reason: PENALTY[why],
            at: now,
            seekersAgree: true,
            hidersAgree: true,
        } satisfies Penalty;
    }
    write({ ...request, state: "agreed", to: end }, changes);
};

/* Rules and stations: free before and after a game, by agreement during it */

const switchStations = (on: string[], off: string[]) =>
    disabledStations.set([
        ...new Set([
            ...disabledStations.get().filter((id) => !on.includes(id)),
            ...off,
        ]),
    ]);

const applyRules = (change: Partial<HouseRules>) => {
    // Answer times keep what held for earlier questions
    if ("minutes" in change || "photoMinutes" in change) setAnswerTimes(change);
    else changeHouseRules(change);
};

/** Records travel as JSON, which drops undefined: null stands for it. */
const swap = (change: object, from: unknown, to: unknown) =>
    Object.fromEntries(
        Object.entries(change).map(([k, v]) => [k, v === from ? to : v]),
    ) as Partial<HouseRules>;

/** Changes house rules at once, or asks the other side during a game. */
export const requestRules = (
    change: Partial<HouseRules>,
    /** For people: "Time to answer: 10 min". */
    label: string,
): "changed" | "asked" => {
    if (!isLocked.get()) {
        applyRules(change);
        return "changed";
    }
    const at = stamp();
    write({
        id: `rules-${at}-${suffix()}`,
        type: "rules",
        name: room.get()?.name,
        change: swap(change, undefined, null),
        label,
        by: mySide(),
        at,
        state: "open",
    });
    return "asked";
};

/** Uses or leaves out stations at once, or asks during a game. */
export const requestStations = (
    { on = [], off = [] }: { on?: string[]; off?: string[] },
    label: string,
): "changed" | "asked" => {
    if (!isLocked.get()) {
        switchStations(on, off);
        return "changed";
    }
    const at = stamp();
    write({
        id: `stations-${at}-${suffix()}`,
        type: "stations",
        name: room.get()?.name,
        on,
        off,
        label,
        by: mySide(),
        at,
        state: "open",
    });
    return "asked";
};

const base = (type: string, label: string) => {
    const at = stamp();
    return {
        id: `${type}-${at}-${suffix()}`,
        name: room.get()?.name,
        label,
        by: mySide(),
        at,
        state: "open" as const,
    };
};

/**
 * Asks the seekers for another hiding place, without a word about where, nor
 * whether it is the zone or, in the endgame, the spot.
 */
export const requestZone = () =>
    write({ ...base("zone", "Change hiding place"), type: "zone" });

/** The Move card: the hiders may change their place without being asked. */
export const playMove = () =>
    write({
        ...base("zone", "Move card"),
        type: "zone",
        card: "move",
        state: "agreed",
    });

/** Changes the set-up at once, or asks the other side during a game. */
export const requestSetup = (
    setup: SetupChange,
    /** For people: "Game area: Luxembourg City". */
    label: string,
): "changed" | "asked" => {
    if (!isLocked.get()) {
        applySetup(setup);
        return "changed";
    }
    write({ ...base("setup", label), type: "setup", setup });
    return "asked";
};

const find = (id: string) =>
    requests.get().find((r) => r.id === id && r.state === "open");

export const agreeRequest = (id: string) => {
    const request = find(id);
    if (!request) return;
    if (request.type === "block") return agreeBlock(request);
    if (request.type === "rules") {
        applyRules(swap(request.change, null, undefined));
    }
    if (request.type === "stations") switchStations(request.on, request.off);
    if (request.type === "setup") applySetup(request.setup);
    if (request.type !== "delete")
        return write({ ...request, state: "agreed" });
    // A question on the map is the seekers' to remove, see `ledger.ts`
    write(
        { ...request, state: "agreed" },
        {
            ...(request.back && photoAsDraft(request.key)),
            ...photoRecords(request.key),
        },
    );
};

export const declineRequest = (id: string) => {
    const request = find(id);
    if (request) write({ ...request, state: "declined" });
};

export const withdrawRequest = (id: string) =>
    writeRecords({ [`q:request-${id}`]: null }, soon);
