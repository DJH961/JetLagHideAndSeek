/**
 * Everything the hider mode does besides drawing React components. Positions
 * stay in the `hider` store: never log them or put them anywhere else.
 */
import * as turf from "@turf/turf";
import _ from "lodash";
import { atom, computed, map } from "nanostores";
import { toast } from "react-toastify";

import { pickAnswer } from "@/lib/answerPreviews";
import { isDark } from "@/lib/appearance";
import {
    additionalMapGeoLocations,
    customStations,
    defaultUnit,
    disabledStations,
    displayHidingZonesOptions,
    hidingRadiusUnits,
    includeDefaultStations,
    mapGeoJSON,
    mapGeoLocation,
    mergeDuplicates,
    polyGeoJSON,
    questions,
    triggerLocalRefresh,
    updateQuestionData,
    useCustomStations,
} from "@/lib/context";
import { startDivisions } from "@/lib/divisions";
import { edition, formatDistance } from "@/lib/edition";
import { dropFlag, raiseFlag } from "@/lib/game/flags";
import {
    amendReply,
    askOf,
    confirmDrawn,
    confirmEntered,
    curses,
    gameClock,
    gameNow,
    houseRules,
    records,
    reply,
    replyOf,
    requests,
    second,
    withdrawReply,
} from "@/lib/game/ledger";
import {
    type Ask,
    deadlineOf,
    type GameClock,
    type HouseRules,
    isActive,
    isPaused,
    phaseOf,
} from "@/lib/game/model";
import { movingNow } from "@/lib/game/move";
import { stopForPause } from "@/lib/game/resting";
import { undoReply } from "@/lib/game/undo";
import {
    hider,
    type HiderBasis,
    type HiderState,
    hidesLocation,
    locationHidden,
    runningEndgame,
} from "@/lib/hider";
import { mapOverlays, type Overlay } from "@/lib/mapOverlays";
import { questionNumber } from "@/lib/numbering";
import { curseTitle, QUESTION_LABELS } from "@/lib/questionStyle";
import { alertVibrate } from "@/lib/share/alerts";
import { clockTick, seekersInZone, serverNow } from "@/lib/share/endgame";
import { LOCATION_FRESH_MS, players, stageOf } from "@/lib/share/gameRoom";
import { showSystemNotice } from "@/lib/share/notify";
import { room } from "@/lib/share/roomSession";
import { zoneRadius } from "@/lib/zoneRadius";
import { answerChoices, currentAnswerId } from "@/maps/answers";
import { leavesMap, type MapArea, withinEdge } from "@/maps/engine";
import { zoneOutside } from "@/maps/geo-utils";
import {
    determineBasis,
    determineHiderAnswer,
    type HiderAnswer,
    questionHash,
} from "@/maps/hiderAnswer";
import type { Question, Questions, Units } from "@/maps/schema";

type LatLng = { lat: number; lng: number };

/* ---------------------------------------------------------------- settings */

/** Follow the phone's position while the page is open. */
export const followGps = atom<boolean>(false);
export const gpsError = atom<string | null>(null);

const update = (patch: Partial<HiderState>) =>
    hider.set({ ...hider.get(), ...patch });

export const setHiderEnabled = (enabled: boolean) => {
    if (!enabled) followGps.set(false);
    update({ enabled });
};

/** The requests of this game for another zone, oldest first. */
const zoneRequests = () => {
    const from = gameClock.get()?.hidingFrom ?? 0;
    return requests
        .get()
        .filter((r) => r.type === "zone" && r.at >= from)
        .sort((a, b) => a.at - b.at);
};

/** Whether one move is open: the seekers agreed, or a Move card was played. */
const mayMoveOnce = () => {
    const { usedZoneRequests = [], zoneAgreed } = hider.get();
    return (
        (!room.get() && !!zoneAgreed) ||
        zoneRequests().some(
            (r) => r.state === "agreed" && !usedZoneRequests.includes(r.id),
        )
    );
};

/** What to store once that move was made, be it to a zone or to a spot. */
const moveUsed = () => ({
    zoneAgreed: false,
    usedZoneRequests: zoneRequests()
        .filter((r) => r.state === "agreed")
        .map((r) => r.id),
});

type Lock = "free" | "locked" | "agreed";
const isSeeking = () => phaseOf(gameClock.get(), gameNow()) === "seeking";

/** After the hiding time the zone stays, unless the seekers agree. */
const zoneLock = (): Lock => {
    if (!hider.get().station || !isSeeking()) return "free";
    return mayMoveOnce() ? "agreed" : "locked";
};

/** This curse lets the hiders move inside their zone during the endgame. */
const UNTETHERED = "untethered-spirit";

/** In the endgame the spot stays too, once it was set or confirmed. */
const spotLock = (): Lock => {
    const state = hider.get();
    if (!state.enabled || !state.spotFixed || !runningEndgame(state)) {
        return "free";
    }
    // The Move card: a new hiding time, for the zone alone
    if (movingNow()) return "free";
    const pauses = gameClock.get()?.pauses;
    const untethered = curses
        .get()
        .some((c) => c.card === UNTETHERED && isActive(c, gameNow(), pauses));
    if (!isSeeking() || untethered) return "free";
    return mayMoveOnce() ? "agreed" : "locked";
};

/** "asked" and "declined" are locked too, by the latest request. */
export type ZoneState = "free" | "locked" | "agreed" | "asked" | "declined";

const withRequest = (lock: Lock): ZoneState => {
    if (lock !== "locked") return lock;
    const last = zoneRequests().at(-1);
    if (last?.state === "open") return "asked";
    return last?.state === "declined" ? "declined" : "locked";
};

export const zoneState = computed(
    [hider, room, gameClock, requests, second],
    () => withRequest(zoneLock()),
);

/** The same for the spot. Nobody but the hiders may learn of it. */
export const spotState = computed(
    [hider, room, gameClock, requests, curses, second],
    () => withRequest(spotLock()),
);

export const isFixed = (state: ZoneState) =>
    state !== "free" && state !== "agreed";

/** The request which waits for the seekers. */
export const openZoneRequest = () =>
    zoneRequests().findLast((r) => r.state === "open");

/** Without a room the players talk; this allows one other zone or spot. */
export const setZoneAgreed = (zoneAgreed: boolean) => update({ zoneAgreed });

/**
 * Another station starts without a running endgame. False when the zone is
 * fixed, also for another platform of the same station.
 */
export const setStation = (station: HiderState["station"]) => {
    const old = hider.get().station;
    const moves =
        station?.id !== old?.id ||
        station?.lat !== old?.lat ||
        station?.lng !== old?.lng;
    if (moves) {
        const lock = zoneLock();
        if (lock === "locked") {
            toast.info("Your zone is fixed. The seekers have to agree first.", {
                toastId: "zone-locked",
            });
            return false;
        }
        closeSpan();
        update({
            endgameStopped: false,
            endgameInside: {},
            ...(lock === "agreed" && moveUsed()),
        });
    }
    update({ station });
    return true;
};

/** So far from the fixed spot still counts as staying there, in metres. */
export const SPOT_TOLERANCE = 30;

/** A spot older than this has to be confirmed when the endgame starts. */
export const SPOT_FRESH_MS = 10 * 60_000;

/**
 * A position chosen by hand stops following GPS. False when the spot is fixed,
 * as in the endgame, and this is another one.
 */
export const setSpot = (lat: number, lng: number) => {
    const lock = spotLock();
    const { spotFixed } = hider.get();
    const running = !!runningEndgame(hider.get());
    const stays =
        lock !== "free" && metres(spotFixed!, { lat, lng }) <= SPOT_TOLERANCE;
    if (lock === "locked" && !stays) {
        toast.info("Your spot is fixed. The seekers have to agree first.", {
            toastId: "spot-locked",
        });
        return false;
    }
    // In the endgame GPS only checks that the hider stays
    if (!running) followGps.set(false);
    update({
        spot: { lat, lng, updatedAt: Date.now() },
        ...(running && !stays && { spotFixed: { lat, lng } }),
        ...(lock === "agreed" && !stays && moveUsed()),
    });
    return true;
};

/**
 * Forgets station, spot and all that hung on them, as before choosing. False
 * once the zone is fixed.
 */
export const removeHidingPlace = () => {
    if (zoneLock() !== "free") {
        toast.info("Your zone is fixed. The seekers have to agree first.", {
            toastId: "zone-locked",
        });
        return false;
    }
    // GPS would bring the spot back
    followGps.set(false);
    gpsError.set(null);
    update({
        station: null,
        spot: null,
        endgameSpans: [],
        endgameStopped: false,
        endgameInside: {},
        endgameToldAt: undefined,
        spotFixed: undefined,
        zoneAgreed: false,
        basisOverrides: {},
    });
    return true;
};

/* The endgame: only on this phone, nobody else ever learns of it */

/** Gives questions without a time of asking the time they were first seen. */
const stampSeen = () => {
    const seenAt = { ...hider.get().seenAt };
    const at = Math.round(gameNow()) - 1;
    let fresh = false;
    for (const question of questions.get()) {
        const asked = (question.data as { submittedAt?: number }).submittedAt;
        if (asked || question.key in seenAt) continue;
        seenAt[question.key] = at;
        fresh = true;
    }
    if (fresh) update({ seenAt });
};

const openSpan = (by: "auto" | "hand") => {
    if (runningEndgame(hider.get())) return;
    stampSeen();
    const from = Math.round(gameNow());
    const state = hider.get();
    const { spot } = state;
    // An older one, or one from before a move, is asked for first
    const known =
        !!spot &&
        Date.now() - spot.updatedAt <= SPOT_FRESH_MS &&
        metresOutsideZone(state, zoneRadius.get(), hidingRadiusUnits.get()) ===
            0;
    update({
        spotFixed: known ? { lat: spot.lat, lng: spot.lng } : undefined,
        endgame: "auto",
        endgameSpans: [
            ...(hider.get().endgameSpans ?? []),
            { from, to: null, by },
        ],
    });
};

const closeSpan = () => {
    if (!runningEndgame(hider.get())) return;
    stampSeen();
    const to = Math.round(gameNow());
    update({
        spotFixed: undefined,
        endgameSpans: hider
            .get()
            .endgameSpans!.map((span) =>
                span.to === null ? { ...span, to } : span,
            ),
    });
};

/** Lasts until stopped by hand, wherever the seekers are. */
export const startEndgame = () => {
    update({ endgameStopped: false });
    openSpan("hand");
};

export const stopEndgame = () => {
    closeSpan();
    const inside = Object.keys(hider.get().endgameInside ?? {}).length > 0;
    update({ endgameStopped: inside });
};

/** A seeker whose location went quiet still counts as inside this long. */
export const LOST_AFTER_MS = 5 * 60_000;
/** Another start this soon is not worth a notification. */
const TELL_AGAIN_MS = 5 * 60_000;

const tellOfStart = () => {
    const now = gameNow();
    if (now - (hider.get().endgameToldAt ?? 0) < TELL_AGAIN_MS) return;
    // `GameNotices.tsx` follows this for the sound and vibration
    update({ endgameToldAt: Math.round(now) });
    if (typeof document === "undefined") return;
    void showSystemNotice(
        {
            title: "Endgame",
            body: hider.get().spotFixed
                ? "Seekers are in your zone. Stay at your spot."
                : "Seekers are in your zone. Open the app and set your spot.",
            tag: "jetlag-endgame",
            kind: "warning",
        },
        null,
        { vibrate: alertVibrate.get() },
    );
};

/**
 * Opens and closes the endgame as seekers come and go. `inside` are those in
 * the zone, `located` all whose location is fresh, wherever they are.
 */
export const followSeekers = (
    inside: readonly string[],
    located: ReadonlySet<string>,
) => {
    const { enabled, station, endgameInside = {} } = hider.get();
    if (!enabled || !station) return;
    const now = Math.round(gameNow());
    const next: Record<string, number> = {};
    for (const [id, seen] of Object.entries(endgameInside)) {
        // Seen elsewhere means they left; silence only after a while
        if (!located.has(id) && now - seen < LOST_AFTER_MS) next[id] = seen;
    }
    for (const id of inside) {
        const seen = endgameInside[id];
        next[id] = seen && now - seen < 30_000 ? seen : now;
    }
    if (!_.isEqual(next, endgameInside)) update({ endgameInside: next });

    if (Object.keys(next).length === 0) {
        if (runningEndgame(hider.get())?.by === "auto") closeSpan();
        if (hider.get().endgameStopped) update({ endgameStopped: false });
        return;
    }
    const phase = phaseOf(gameClock.get(), gameNow());
    if (phase === "hiding" || phase === "found") return;
    if (hider.get().endgameStopped || runningEndgame(hider.get())) return;
    openSpan("auto");
    tellOfStart();
};

/** Looks where the seekers are and follows them. */
const watchSeekers = () => {
    const state = hider.get();
    if (!room.get()) return;
    const list = players.get();
    const now = serverNow();
    followSeekers(
        seekersInZone({
            players: list,
            station: state.station,
            radius: zoneRadius.get(),
            unit: hidingRadiusUnits.get(),
            now,
            inside: new Set(Object.keys(state.endgameInside ?? {})),
        }).map((x) => x.clientId),
        new Set(
            list
                .filter(
                    (x) =>
                        x.location && now - x.location.at < LOCATION_FRESH_MS,
                )
                .map((x) => x.clientId),
        ),
    );
};

/** The hider's choice for one question; the automatic one is not stored. */
export const setBasis = (question: Question, basis: HiderBasis) => {
    const state = hider.get();
    const overrides = { ...state.basisOverrides };
    delete overrides[question.key];
    const automatic = determineBasis(
        question,
        { ...state, basisOverrides: overrides },
        zoneRadius.get(),
        hidingRadiusUnits.get(),
    );
    if (automatic !== basis) overrides[question.key] = basis;
    update({ basisOverrides: overrides });
};

/** Takes over the position of the old hider mode once, then forgets it. */
export const migrateHiderMode = (
    storage: Pick<Storage, "getItem" | "removeItem">,
) => {
    const raw = storage.getItem("isHiderMode");
    if (raw === null) return;
    try {
        const old = JSON.parse(raw);
        if (
            Number.isFinite(old?.latitude) &&
            Number.isFinite(old?.longitude) &&
            !hider.get().spot
        ) {
            update({
                enabled: true,
                spot: {
                    lat: old.latitude,
                    lng: old.longitude,
                    updatedAt: Date.now(),
                },
            });
        }
    } catch {
        // Nothing usable was stored
    }
    storage.removeItem("isHiderMode");
};

/* ----------------------------------------------------------------- answers */

export type HiderAnswerState =
    /** `previous` is the answer before a small change such as a GPS update. */
    | { state: "loading"; previous?: HiderAnswer }
    | { state: "ready"; answer: HiderAnswer };

/** By question key, for every question without an unchanged sent answer. */
export const hiderAnswers = map<Record<number, HiderAnswerState>>({});

interface Run {
    input: string;
    similar: string;
    controller: AbortController;
}

const runs = new Map<number, Run>();
const cache = new Map<string, HiderAnswer>();
/** Bumped when data outside the question and positions changes. */
let revision = 0;

const inputsOf = (question: Question, state: HiderState) => {
    const radius = zoneRadius.get();
    const unit = hidingRadiusUnits.get();
    const basis = determineBasis(question, state, radius, unit);
    const point = basis === "spot" ? state.spot : state.station;
    const similar = JSON.stringify([
        questionHash(question),
        basis,
        state.station?.id,
        state.station?.name,
        radius,
        unit,
        edition.get(),
        defaultUnit.get(),
        revision,
    ]);
    // Rounded to about a metre, so that GPS noise doesn't start over
    const input =
        similar +
        (point ? `${point.lat.toFixed(5)},${point.lng.toFixed(5)}` : "");
    return { input, similar, basis, radius, unit };
};

const forget = (key: number) => {
    runs.get(key)?.controller.abort();
    runs.delete(key);
    if (key in hiderAnswers.get()) hiderAnswers.setKey(key, undefined as never);
};

/** True while the sent answer still belongs to the question as it is now. */
export const isSentCurrent = (question: Question, state: HiderState) =>
    state.sent[question.key]?.questionHash === questionHash(question);

/**
 * Sent answers a hider is correcting, by key, with the time of the reply. The
 * sent one counts for everybody until the new one takes its place.
 */
export const changing = map<Record<number, number | undefined>>({});

export const isChanging = (key: number) => {
    const at = changing.get()[key];
    return at !== undefined && replyOf(key)?.at === at;
};

export const cancelChange = (key: number) => {
    changing.setKey(key, undefined);
    recompute();
};

/**
 * Whether nothing is left to work out. In a room a sent answer which the
 * question no longer holds has to be sent again, unless the reply carries it
 * and is still to be put on the question.
 */
const isDone = (question: Question, state: HiderState) => {
    const told = replyOf(question.key);
    // Vetoed, randomized or unanswerable
    if (told && told.outcome !== "answered") return true;
    if (isChanging(question.key)) return false;
    // A seeker entered it; ours still has to confirm or correct that
    if (told?.entered) return false;
    return (
        isSentCurrent(question, state) &&
        !(room.get() && currentAnswerId(question) === null && !told?.patch)
    );
};

const computeOne = (question: Question, state: HiderState) => {
    const { key } = question;
    const { input, similar, basis, radius, unit } = inputsOf(question, state);
    const running = runs.get(key);
    if (running?.input === input) return;
    running?.controller.abort();

    const controller = new AbortController();
    runs.set(key, { input, similar, controller });

    const done = (answer: HiderAnswer) =>
        hiderAnswers.setKey(key, { state: "ready", answer });

    // Without a radius, "inside the zone" can't be told
    if (!(radius > 0) && state.endgame === "auto" && state.station) {
        done({
            status: "unknown",
            basis,
            message: "Set a hiding zone radius above 0 under Stations.",
        });
        return;
    }

    const cached = cache.get(input);
    if (cached) {
        done(cached);
        return;
    }

    const current = hiderAnswers.get()[key];
    const previous =
        running?.similar !== similar
            ? undefined
            : current?.state === "ready"
              ? current.answer
              : current?.previous;
    hiderAnswers.setKey(key, { state: "loading", previous });

    determineHiderAnswer(question, state, radius, unit, controller.signal)
        .then((answer) => {
            if (controller.signal.aborted) return;
            if (answer.status === "ok") {
                if (cache.size >= 200) cache.clear();
                cache.set(input, answer);
            }
            done(answer);
        })
        .catch(() => {
            if (controller.signal.aborted) return;
            done({
                status: "unknown",
                basis,
                message: "Could not work out this answer. Try again.",
            });
        });
};

/**
 * A held back answer must not land on a question which was asked again or has
 * changed since.
 */
const withdrawStale = (question: Question, state: HiderState) => {
    const told = replyOf(question.key);
    if (
        told?.outcome !== "answered" ||
        told.entered ||
        stageOf(question) !== "submitted"
    ) {
        return;
    }
    const askedAt =
        (question.data as { submittedAt?: number }).submittedAt ?? 0;
    const changed =
        told.revealAt > gameNow() &&
        !!state.sent[question.key] &&
        !isSentCurrent(question, state);
    // Some slack, as the two phones' clocks differ a little
    if (changed || told.at < askedAt - 30_000) withdrawReply(question.key);
};

/** Brings `hiderAnswers` up to date. Newer inputs replace running work. */
export const recompute = () => {
    if (hider.get().enabled) stampSeen();
    const state = hider.get();
    const list: Questions = state.enabled
        ? questions.get().filter((q) => !curseTitle(q))
        : [];
    const wanted = new Set<number>();

    for (const question of list) {
        withdrawStale(question, state);
        if (isDone(question, state)) continue;
        wanted.add(question.key);
        computeOne(question, state);
    }

    const known = [...runs.keys(), ...Object.keys(hiderAnswers.get())];
    for (const key of known.map(Number)) {
        if (!wanted.has(key)) forget(key);
    }
};

export const retryAnswer = (key: number) => {
    forget(key);
    recompute();
};

/* ----------------------------------------------------------------- sending */

/** Without a room and without a clock nobody keeps replies. */
const keepsReplies = () => !!room.get() || !!gameClock.get();

/** The deadline an answer can be held back to; null when there is none. */
export const holdUntil = (
    ask: Ask | undefined,
    clock: GameClock | null,
    now: number,
) => {
    if (!ask) return null;
    const deadline = deadlineOf(ask, clock);
    return Number.isFinite(deadline) && deadline > now ? deadline : null;
};

/** What the seekers have seen already can't wait for the deadline. */
const canHold = (key: number) =>
    keepsReplies() &&
    !((replyOf(key)?.revealAt ?? Infinity) <= gameNow()) &&
    holdUntil(askOf(key), gameClock.get(), gameNow()) !== null;

/** Questions whose cards were drawn for a reply which was then changed. */
const drawn = new Set<number>();

const tell = (
    key: number,
    label: string | undefined,
    patch?: Record<string, unknown>,
    atDeadline = false,
) => {
    const before = replyOf(key);
    if (before?.entered) {
        // The seekers play with theirs already: ours replaces it, at its time.
        // The patch has to go along, as their question holds the other answer
        amendReply(key, { label, patch });
        updateQuestionData(key, { ...patch, answered: true });
        return;
    }
    reply(key, "answered", { label, patch, atDeadline });
    if (before?.drawnAt || drawn.has(key)) confirmDrawn(key);
};

/**
 * A correction of what the seekers already saw must not count as late. The
 * patch goes along: a seeker may enter another answer before ours arrives.
 */
const tellNow = (
    key: number,
    label: string,
    patch: Record<string, unknown>,
) => {
    const told = replyOf(key);
    if (!keepsReplies()) return;
    if (told && told.revealAt <= gameNow()) {
        amendReply(key, { label, patch });
        return;
    }
    tell(key, label, patch);
};

/** A veto and the like stand instead of an answer. */
const isOtherwiseReplied = (key: number) => {
    const told = replyOf(key);
    return !!told && told.outcome !== "answered";
};

/** Questions for which tapped answers wait until the deadline. */
export const holdPicks = map<Record<number, boolean>>({});

const remember = (key: number, sent: HiderState["sent"][number]) =>
    update({ sent: { ...hider.get().sent, [key]: sent } });

const answerFlag = (key: number) => `answer-${key}`;

/**
 * Tells the seekers when an answer is another one than the app works out by
 * itself, picked by hand or by counting from the other place. They are not
 * told which of the two, nor the app's own answer.
 */
const flagAnswer = async (
    question: Question,
    state: HiderState,
    answerId: string,
) => {
    if (!room.get()) return;
    const { key } = question;
    const own = await determineHiderAnswer(
        question,
        { ...state, basisOverrides: _.omit(state.basisOverrides, key) },
        zoneRadius.get(),
        hidingRadiusUnits.get(),
        new AbortController().signal,
    ).catch(() => null);
    // Undone or corrected meanwhile
    if (hider.get().sent[key]?.answerId !== answerId) return;
    // Where the app is not sure, the hiders know better
    if (own?.status !== "ok" || own.closeCall || own.answerId === answerId) {
        dropFlag(answerFlag(key));
        return;
    }
    const revealAt = replyOf(key)?.revealAt ?? 0;
    raiseFlag(answerFlag(key), {
        title: "Answer chosen by hand",
        detail: "Not what the app worked out",
        key,
        side: "hiders",
        // One held back must not be told of before its time
        at: Math.round(Math.max(gameNow(), revealAt)),
    });
};

/**
 * Sends the computed answer and freezes it. With `atDeadline` the question
 * stays as it is and the seekers see the answer when the time is up. False when
 * there is no up to date answer to send.
 */
export const sendAnswer = (
    key: number,
    { atDeadline = false }: { atDeadline?: boolean } = {},
) => {
    if (stopForPause()) return true;
    const state = hider.get();
    const question = questions.get().find((q) => q.key === key);
    const entry = hiderAnswers.get()[key];
    if (!question || entry?.state !== "ready") return false;
    const { answer } = entry;
    if (answer.status !== "ok" || isOtherwiseReplied(key)) return false;
    if (runs.get(key)?.input !== inputsOf(question, state).input) return false;

    const held = atDeadline && canHold(key);
    const sent = {
        answerId: answer.answerId,
        label: answer.label,
        basis: answer.basis,
        at: Date.now(),
        questionHash: questionHash(question),
        previousAnswerId: currentAnswerId(question),
    };
    picking.delete(key);
    changing.setKey(key, undefined);
    // Once all is written, as it looks at the reply
    if (key in state.basisOverrides) {
        void Promise.resolve().then(() =>
            flagAnswer(question, state, sent.answerId),
        );
    } else dropFlag(answerFlag(key));
    if (replyOf(key)?.entered) {
        if (sent.previousAnswerId === sent.answerId) confirmEntered(key);
        else tell(key, answer.label, answer.patch);
        remember(key, sent);
        return true;
    }
    if (held) {
        tell(key, answer.label, answer.patch, true);
    } else {
        pickAnswer(key, answer.answerId);
    }
    remember(key, sent);
    if (!held) tellNow(key, answer.label, answer.patch);
    return true;
};

/** Hand-picked answers whose patch is still being worked out. */
const picking = new Map<number, HiderState["sent"][number]>();

/** Loads what the answer means first: without it nothing may be sent. */
const sendLoaded = async (
    question: Question,
    sent: HiderState["sent"][number],
    before: HiderState["sent"][number] | undefined,
    held: boolean,
) => {
    const { key } = question;
    const told = replyOf(key);
    picking.set(key, sent);
    const drop = () => update({ sent: _.omit(hider.get().sent, key) });
    try {
        const choice = (await answerChoices(question)).find(
            (x) => x.id === sent.answerId,
        );
        // Undone or replaced while working
        if (picking.get(key) !== sent) return;
        if (!choice) throw new Error("No such answer.");
        const current = questions.get().find((q) => q.key === key);
        if (!current || questionHash(current) !== sent.questionHash) {
            throw new Error("The question changed.");
        }
        picking.delete(key);
        // Another hider vetoed it or the like meanwhile
        if (isOtherwiseReplied(key)) return drop();
        if (held || replyOf(key)?.entered) {
            tell(key, sent.label, choice.patch, held);
        } else {
            updateQuestionData(key, { ...choice.patch, answered: true });
            tellNow(key, sent.label, choice.patch);
        }
        void flagAnswer(question, hider.get(), sent.answerId);
    } catch {
        if (picking.get(key) !== sent) return;
        picking.delete(key);
        // Nothing went out, so any reply there is stays: the one sent before,
        // another hider's or a seeker's, also if it came meanwhile
        if (before && replyOf(key)?.at === told?.at) remember(key, before);
        else drop();
        toast.error("Could not send the answer. Try again.", {
            toastId: "hider-save",
        });
    }
};

/** In a room: sends an answer the hider picked by hand. */
export const sendChosen = (
    key: number,
    {
        answerId,
        label,
        radius,
        unit,
        atDeadline,
    }: {
        answerId: string;
        label: string;
        radius: number;
        unit: Units;
        /** As chosen for this question, if not given. */
        atDeadline?: boolean;
    },
) => {
    const state = hider.get();
    const question = questions.get().find((q) => q.key === key);
    if (!question || isOtherwiseReplied(key) || stopForPause()) return;
    const sent = {
        answerId,
        label,
        basis: determineBasis(question, state, radius, unit),
        at: Date.now(),
        questionHash: questionHash(question),
        // Undo makes the question wait for an answer again
        previousAnswerId: null,
    };
    const waiting = (replyOf(key)?.revealAt ?? 0) > gameNow();
    const held =
        (atDeadline ?? (holdPicks.get()[key] || waiting)) && canHold(key);
    picking.delete(key);
    changing.setKey(key, undefined);
    const entered = !!replyOf(key)?.entered;
    if (entered && currentAnswerId(question) === answerId) {
        confirmEntered(key);
        remember(key, sent);
        void flagAnswer(question, state, answerId);
        return;
    }
    const before = state.sent[key];
    remember(key, sent);
    void sendLoaded(question, sent, before, held);
};

/** Lets the seekers see a held back answer at once. */
export const showNow = (key: number) => {
    const told = replyOf(key);
    if (told?.outcome === "answered" && !told.entered) {
        tell(key, told.label, told.patch);
    }
};

/**
 * Unlocks a sent answer and puts back what the question said before. Also takes
 * back a reply, such as one held back by another hider.
 */
export const undoSent = (key: number) => {
    picking.delete(key);
    dropFlag(answerFlag(key));
    const told = replyOf(key);
    if (told?.entered) {
        // The seekers' own entry is not ours to take back
        update({ sent: _.omit(hider.get().sent, key) });
        return;
    }
    if (told) {
        if (told.drawnAt) drawn.add(key);
        // First, or the held back answer would be put on the question again
        withdrawReply(key);
    }
    const sent = { ...hider.get().sent };
    const old = sent[key];
    if (!old) return;
    const question = questions.get().find((q) => q.key === key);
    const saved = question ? currentAnswerId(question) : undefined;
    // Null also while the sent answer is still being saved; this cancels that
    if (saved === old.answerId || saved === null) {
        pickAnswer(key, old.previousAnswerId ?? null);
    }
    delete sent[key];
    update({ sent });
};

/**
 * To correct a sent answer, which stays in force meanwhile. Where nobody keeps
 * replies, it is simply taken back.
 */
export const changeSent = (key: number) => {
    const told = replyOf(key);
    if (told?.outcome !== "answered") return undoSent(key);
    changing.setKey(key, told.at);
    recompute();
};

/** A misclick: the question waits for an answer again, on every phone. */
export const takeBackReply = (key: number) => {
    // Also a hand picked answer which is still being worked out
    picking.delete(key);
    // Corrected or confirmed instead
    if (replyOf(key)?.entered) return false;
    dropFlag(answerFlag(key));
    return undoReply(key);
};

/** What to paste into the chat, such as "Radar 2 km: Inside". */
export const answerText = (question: Question, label: string) => {
    const data = question.data as any;
    const detail =
        question.id === "radius"
            ? formatDistance({ value: data.radius, unit: data.unit })
            : question.id === "thermometer"
              ? ""
              : String(data.type ?? data.locationType ?? "")
                    .replace(/-full$/, "")
                    .replace(/[_-]/g, " ");
    return `${[QUESTION_LABELS[question.id], detail].filter(Boolean).join(" ")}: ${label}`;
};

/* -------------------------------------------------------- status, warnings */

export const metres = (from: LatLng, to: LatLng) =>
    turf.distance([from.lng, from.lat], [to.lng, to.lat], { units: "meters" });

/** How many metres the spot is outside the hiding zone; 0 when inside. */
export const metresOutsideZone = (
    state: HiderState,
    radius: number,
    unit: Units,
) => {
    if (!state.station || !state.spot || !(radius > 0)) return 0;
    const over =
        metres(state.spot, state.station) -
        turf.convertLength(radius, unit, "meters");
    return over > 0 ? Math.ceil(over) : 0;
};

/** Which questions not yet sent are answered from the spot. */
export const spotQuestions = (
    list: Questions,
    state: HiderState,
    radius: number,
    unit: Units,
) =>
    list
        .filter(
            (q) =>
                !curseTitle(q) &&
                !isSentCurrent(q, state) &&
                determineBasis(q, state, radius, unit) === "spot",
        )
        .map((q) => questionNumber(list, q.key))
        .sort((a, b) => a - b);

export const basisSentence = (
    list: Questions,
    state: HiderState,
    radius: number,
    unit: Units,
) => {
    if (!state.station) return "Choose your station to get answers.";
    if (state.endgame === "on" || runningEndgame(state)) {
        return state.spot
            ? "Questions asked now are answered from your spot."
            : "Questions asked now need your exact spot.";
    }
    const fromSpot = spotQuestions(list, state, radius, unit);
    const which = `question${fromSpot.length === 1 ? "" : "s"} ${fromSpot.join(", ")}`;
    return fromSpot.length === 0
        ? "Questions asked now are answered from your station."
        : `From your station, except ${which}${state.spot ? " answered from your spot" : ", which need your exact spot"}.`;
};

/** Whether the spot lies off the map, where only "zone" allows hiding. */
export const isOffMap = (
    point: LatLng | null,
    gameArea: MapArea | null,
    edge: HouseRules["edge"] = "inside",
) =>
    edge !== "zone" &&
    !!point &&
    !!gameArea?.features.length &&
    !gameArea.features.some((part) =>
        turf.booleanPointInPolygon([point.lng, point.lat], part),
    );

/**
 * Whether the answers on the map leave nothing of the hiding zone. `mask` is
 * the eliminated area as in `questionFinishedMapData`.
 */
export const isZoneEliminated = (
    station: LatLng,
    mask: any,
    radius: number,
    unit: Units,
    gameArea: MapArea | null = null,
    edge: HouseRules["edge"] = "inside",
) => {
    if (!mask?.features?.length || !(radius > 0)) return false;
    try {
        // The part off the map is never ruled out by the map
        if (
            edge === "zone" &&
            gameArea &&
            leavesMap(
                turf.circle([station.lng, station.lat], radius, {
                    units: unit,
                }),
                gameArea,
            )
        ) {
            return false;
        }
        return !zoneOutside(
            turf.circle([station.lng, station.lat], radius, {
                units: unit,
                steps: 64,
            }),
            mask.features,
        );
    } catch {
        return false;
    }
};

/** Radar and thermometer answers which alone rule out the whole zone. */
export const rulingOutQuestions = (
    station: LatLng,
    list: Questions,
    radius: number,
    unit: Units,
) => {
    const zone = turf.convertLength(radius, unit, "meters");
    return list.flatMap((q) => {
        if (q.data.answered === false) return [];
        let out = false;
        if (q.id === "radius") {
            const { lat, lng, within } = q.data;
            const reach = turf.convertLength(
                q.data.radius,
                q.data.unit,
                "meters",
            );
            const distance = metres(station, { lat: lat!, lng: lng! });
            out = within ? distance - zone > reach : distance + zone < reach;
        } else if (q.id === "thermometer") {
            const { latA, lngA, latB, lngB, warmer } = q.data;
            // Positive when the station is closer to the end
            const gain =
                metres(station, { lat: latA!, lng: lngA! }) -
                metres(station, { lat: latB!, lng: lngB! });
            out = (warmer ? -gain : gain) > 2 * zone;
        }
        if (!out) return [];
        const number = questionNumber(list, q.key);
        const curse = curseTitle(q);
        if (curse) return [curse];
        return [`question ${number} (${QUESTION_LABELS[q.id]})`];
    });
};

/* ---------------------------------------------------------------- overlays */

/** A theme colour in a form Leaflet accepts. */
export const tokenColor = (name: string) => {
    if (typeof document === "undefined") return "#1F6FB2";
    const value = getComputedStyle(document.documentElement)
        .getPropertyValue(name)
        .trim();
    return value ? `hsl(${value})` : "#1F6FB2";
};

export const hiderOverlays = (
    state: HiderState,
    radius: number,
    unit: Units,
    gameArea: MapArea | null = null,
    edge: HouseRules["edge"] = "inside",
): Overlay[] => {
    if (!state.enabled) return [];
    const overlays: Overlay[] = [];
    const { station, spot } = state;

    if (station) {
        if (radius > 0) {
            const color = tokenColor("--ring");
            overlays.push({
                type: "area",
                id: "hider-zone",
                area: withinEdge(
                    turf.circle([station.lng, station.lat], radius, {
                        units: unit,
                        steps: 64,
                    }),
                    gameArea,
                    edge,
                ),
                // Its edge matters now
                strong: !!runningEndgame(state),
                fill: color,
                fillOpacity: 0.08,
                stroke: color,
            });
        }
        overlays.push({
            type: "point",
            id: "hider-station",
            kind: "station",
            lat: station.lat,
            lng: station.lng,
            label: station.name || "Your station",
        });
    }
    if (spot) {
        overlays.push({
            type: "point",
            id: "hider-spot",
            kind: "person",
            lat: spot.lat,
            lng: spot.lng,
            label: "You",
            // A fixed one can't be dragged away
            onMove: spotLock() === "locked" ? undefined : setSpot,
        });
    }
    return overlays;
};

const draw = () => {
    if (hidesLocation.get()) {
        mapOverlays.setKey("hider", undefined);
        return;
    }
    const overlays = hiderOverlays(
        hider.get(),
        zoneRadius.get(),
        hidingRadiusUnits.get(),
        mapGeoJSON.get() as MapArea | null,
        houseRules.get().edge,
    );
    mapOverlays.setKey("hider", overlays.length > 0 ? overlays : undefined);
};

/* ----------------------------------------------------------------- running */

/** Metres between me and my fixed spot by GPS; 0 while I am there. */
export const awayFromSpot = atom(0);
/** Counts how often I left it, for the sound and the toast. */
export const leftSpot = atom(0);
/** GPS fixes in a row which were too far away. */
let far = 0;

const backAtSpot = () => {
    far = 0;
    awayFromSpot.set(0);
};

/** Only on this phone: that a hider must not move tells of the endgame. */
const checkSpot = (here: LatLng, accuracy: number) => {
    const { spotFixed } = hider.get();
    if (!spotFixed || spotLock() !== "locked") return backAtSpot();
    const gap = metres(spotFixed, here);
    if (gap <= SPOT_TOLERANCE) return backAtSpot();
    // It may still be the spot, or the jump of a single fix
    if (gap - accuracy > SPOT_TOLERANCE) far++;
    if (far < 2) return;
    const before = awayFromSpot.get();
    awayFromSpot.set(Math.round(gap / 10) * 10);
    if (before > 0 || hidesLocation.get()) return;
    leftSpot.set(leftSpot.get() + 1);
    if (typeof document === "undefined") return;
    void showSystemNotice(
        {
            title: "You left your spot",
            body: "Go back to it, or ask the seekers",
            tag: "jetlag-left-spot",
            kind: "warning",
        },
        null,
        { vibrate: alertVibrate.get() },
    );
};

/** Metres outside my fixed zone by GPS; 0 while I am in it. */
export const awayFromZone = atom(0);
/** Beyond the edge this is no longer the GPS or the platform. */
const ZONE_TOLERANCE = 50;
/** So far away the seekers are told at once, metres from spot and zone. */
const FAR_FROM_SPOT = 100;
const FAR_FROM_ZONE = 150;
/** Nearer than that, they are told once it has lasted this long. */
export const AWAY_TOO_LONG_MS = 4 * 60_000;

/** When I was first seen away, how often in a row far away, and if told. */
let gone: { since: number; far: number; told: boolean } | null = null;

/**
 * When the seekers are told of it, for the hiders' own screen: they see how
 * long is left, how far would be too far at once, and when it was sent.
 */
export interface AwayWarning {
    from: "spot" | "zone";
    /** Of this phone's clock. */
    dueAt: number;
    /** Metres from the spot or from the edge of the zone. */
    atOnce: number;
    /** Of this phone's clock; absent while nobody was told. */
    sentAt?: number;
}
export const awayWarning = atom<AwayWarning | null>(null);
/** The last warning which ended as the hider came back, not by a pause. */
export const cameBack = atom<AwayWarning | null>(null);

const backInPlace = () => {
    gone = null;
    if (awayWarning.get()) awayWarning.set(null);
    awayFromZone.set(0);
};

/**
 * Whether I left where I have to stay. A little and for a short time only
 * warns me. More is told to the seekers in words which are the same for the
 * zone and the spot, so that they learn neither the place nor of the endgame.
 */
const checkPlace = (here: LatLng, accuracy: number) => {
    const { enabled, station, spotFixed } = hider.get();
    const atSpot = !!spotFixed && spotLock() === "locked";
    if (
        !enabled ||
        !station ||
        (!atSpot && zoneLock() !== "locked") ||
        isPaused(gameClock.get(), gameNow()) ||
        movingNow()
    ) {
        return backInPlace();
    }
    const zone = turf.convertLength(
        zoneRadius.get(),
        hidingRadiusUnits.get(),
        "meters",
    );
    if (!atSpot && !(zone > 0)) return backInPlace();
    const gap = atSpot ? metres(spotFixed, here) : metres(station, here) - zone;
    const allowed = atSpot ? SPOT_TOLERANCE : ZONE_TOLERANCE;
    if (gap <= allowed) {
        if (awayWarning.get()) cameBack.set(awayWarning.get());
        return backInPlace();
    }
    const sure = gap - accuracy;
    // It may still be inside
    if (sure <= allowed) return;
    const now = Date.now();
    gone ??= { since: now, far: 0, told: false };
    gone.far =
        sure > (atSpot ? FAR_FROM_SPOT : FAR_FROM_ZONE) ? gone.far + 1 : 0;
    if (!atSpot && (gone.far > 0 || now - gone.since > 10_000)) {
        const before = awayFromZone.get();
        awayFromZone.set(Math.round(gap / 10) * 10);
        if (
            before === 0 &&
            !hidesLocation.get() &&
            typeof document !== "undefined"
        ) {
            void showSystemNotice(
                {
                    title: "You left your hiding zone",
                    body: "Go back into it",
                    tag: "jetlag-left-zone",
                    kind: "warning",
                },
                null,
                { vibrate: alertVibrate.get() },
            );
        }
    }
    // Without a running round in a room nobody is told
    const clock = gameClock.get();
    if (!room.get() || !clock || clock.foundAt !== null) return;
    if (!awayWarning.get()) {
        awayWarning.set({
            from: atSpot ? "spot" : "zone",
            dueAt: gone.since + AWAY_TOO_LONG_MS,
            atOnce: atSpot ? FAR_FROM_SPOT : FAR_FROM_ZONE,
        });
    }
    if (gone.told) return;
    // One fix alone can be a jump
    if (gone.far < 3 && now - gone.since < AWAY_TOO_LONG_MS) return;
    gone.told = true;
    // Several hiders who move together are told of once
    raiseFlag(`place-${Math.floor(gameNow() / (10 * 60_000))}`, {
        title: "The hiders may be out of place",
        detail: "They may have left where they should be",
        side: "hiders",
    });
    awayWarning.set({ ...awayWarning.get()!, sentAt: now });
};

/** A GPS position moves the spot, or during the endgame only checks it. */
export const takeFix = (here: LatLng, accuracy = 0) => {
    checkSpot(here, accuracy);
    checkPlace(here, accuracy);
    const now = Date.now();
    const state = hider.get();
    const { spot } = state;
    if (!followGps.get()) return;
    const fixed = spotLock() !== "free";
    const near = fixed ? SPOT_TOLERANCE : 5;
    // Ignore jitter, but keep the "updated" time honest
    if (spot && metres(spot, here) < near) {
        if (now - spot.updatedAt > 10_000) {
            update({ spot: { ...spot, updatedAt: now } });
        }
        return;
    }
    if (fixed) return;
    update({
        spot: { ...here, updatedAt: now },
        ...(runningEndgame(state) &&
            accuracy <= SPOT_TOLERANCE && { spotFixed: here }),
    });
};

/** Whether the browser gives the position without asking first. */
const gpsAllowed = atom(false);
const askWhetherAllowed = () => {
    if (typeof navigator === "undefined") return;
    navigator.permissions
        ?.query({ name: "geolocation" })
        .then((status) => {
            const look = () => gpsAllowed.set(status.state === "granted");
            look();
            status.onchange = look;
        })
        // Some browsers don't know it; then only following checks the spot
        .catch(() => {});
};

/** Whether GPS runs: to follow me, or to check that I stay where I hide. */
export const watchesGps = computed(
    [followGps, gpsAllowed, spotState, zoneState],
    (follow, allowed, spot, zone) =>
        follow || (allowed && (isFixed(spot) || isFixed(zone))),
);

/** The edge of a zone does not need the battery which a spot does. */
const gpsMode = computed(
    [watchesGps, followGps, spotState],
    (watch, follow, spot) =>
        !watch ? "off" : follow || isFixed(spot) ? "exact" : "rough",
);

const watchGps = (exact: boolean) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
        gpsError.set("This device has no GPS. Tap the map or paste instead.");
        followGps.set(false);
        return undefined;
    }
    const id = navigator.geolocation.watchPosition(
        ({ coords }) => {
            gpsError.set(null);
            takeFix(
                { lat: coords.latitude, lng: coords.longitude },
                coords.accuracy,
            );
        },
        (error) => {
            gpsError.set(
                error.code === 1
                    ? "Location access is blocked. Allow it in your browser settings."
                    : "No GPS signal right now. Your last spot is kept.",
            );
            if (error.code === 1) followGps.set(false);
        },
        { enableHighAccuracy: exact, maximumAge: exact ? 5000 : 30_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
};

/** Keeps answers, the map overlay and GPS following up to date. */
export const startHiderController = ({ debounceMs = 250 } = {}) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
        clearTimeout(timer);
        timer = setTimeout(recompute, debounceMs);
    };
    const reload = () => {
        revision++;
        cache.clear();
        schedule();
    };

    let stopGps: (() => void) | undefined;

    const stops = [
        startDivisions(),
        hider.listen(() => {
            draw();
            schedule();
        }),
        ...[questions, triggerLocalRefresh, edition, defaultUnit].map((store) =>
            store.listen(schedule),
        ),
        // Replies of other hiders
        records.listen(schedule),
        ...[players, clockTick, zoneRadius, gameClock, hider].map((store) =>
            (store as { listen: (run: () => void) => () => void }).listen(
                watchSeekers,
            ),
        ),
        ...[mapGeoJSON, houseRules].map((store) =>
            (store as { listen: (run: () => void) => () => void }).listen(draw),
        ),
        ...[zoneRadius, hidingRadiusUnits].map((store) =>
            store.listen(() => {
                draw();
                schedule();
            }),
        ),
        ...[
            polyGeoJSON,
            mapGeoLocation,
            additionalMapGeoLocations,
            customStations,
            disabledStations,
            useCustomStations,
            includeDefaultStations,
            mergeDuplicates,
            displayHidingZonesOptions,
        ].map((store) => store.listen(reload)),
        isDark.listen(draw),
        hidesLocation.listen(draw),
        // With the place gone, as in a new round, nothing is left to hide
        hider.listen((now, before) => {
            const had = before.station || before.spot;
            if (had && !now.station && !now.spot) locationHidden.set(false);
        }),
        gpsMode.subscribe((mode) => {
            stopGps?.();
            stopGps = mode === "off" ? undefined : watchGps(mode === "exact");
        }),
        zoneState.listen((state) => {
            if (!isFixed(state)) backInPlace();
        }),
        spotState.listen((state) => {
            if (!isFixed(state)) backAtSpot();
            draw();
        }),
    ];
    askWhetherAllowed();

    draw();
    schedule();

    return () => {
        clearTimeout(timer);
        stops.forEach((stop) => stop());
        stopGps?.();
        for (const key of [...runs.keys()]) forget(key);
        cache.clear();
        mapOverlays.setKey("hider", undefined);
    };
};

let running: (() => void) | undefined;

/** Starts the controller once in the browser; safe to call repeatedly. */
export const ensureHiderController = () => {
    if (running || typeof window === "undefined") return;
    migrateHiderMode(window.localStorage);
    running = startHiderController();
};
