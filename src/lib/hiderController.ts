/**
 * Everything the hider mode does besides drawing React components. Positions
 * stay in the `hider` store: never log them or put them anywhere else.
 */
import { persistentAtom } from "@nanostores/persistent";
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
import { dropFlag, raiseFlag, takesFlags } from "@/lib/game/flags";
import {
    hideEnd,
    hideEndNow,
    stationReminder,
    stepsFor,
} from "@/lib/game/hideDeadline";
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
    type EndgameSpan,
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
import { roundCount } from "@/lib/share/gameEvents";
import { LOCATION_FRESH_MS, players, stageOf } from "@/lib/share/gameRoom";
import { showSystemNotice } from "@/lib/share/notify";
import { room } from "@/lib/share/roomSession";
import {
    EXACT_M,
    type GpsFix,
    type GpsView,
    newFilter,
    newStillness,
    POOR_M,
    ROUGHEST_M,
    STILL_MS,
} from "@/lib/spotGps";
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

const json = { encode: JSON.stringify, decode: JSON.parse };

/**
 * Follow the phone's position while the page is open. On unless the player
 * switched it off, which is kept; GPS runs only for a hider with a station,
 * see `watchesGps`, and the position stays on this phone.
 */
export const followGps = persistentAtom<boolean>("followGps", true, json);
/**
 * Off only for this hiding place, as its spot was locked. GPS still watches
 * whether the hider stays there, other than when the player wants none at all.
 */
const followPaused = persistentAtom<boolean>("followGpsPaused", false, json);

/*
 * One truth: a spot is locked if it does not follow GPS. `spot.locked` only
 * mirrors that for the screens.
 */
/** What the app switched it to itself. Listeners may hear of it later, when
 *  this happens within another one. */
let byApp: boolean | null = null;
const setFollow = (follow: boolean) => {
    if (followGps.get() === follow) return;
    byApp = follow;
    // First, as whoever follows the switch may look at both
    followPaused.set(!follow);
    followGps.set(follow);
};
followGps.listen((follow) => {
    if (byApp === follow) {
        byApp = null;
    } else if (follow && spotLock() !== "free") {
        // Not while the endgame holds it, but GPS may watch over it then
        return setFollow(false);
    } else {
        // The player's own choice
        followPaused.set(false);
    }
    update({});
});

/** For a new hiding place, unless the player wants no GPS at all. */
const resumeFollowing = () => {
    if (followPaused.get()) setFollow(true);
};
roundCount.listen(resumeFollowing);

export const gpsError = atom<string | null>(null);

const update = (patch: Partial<HiderState>) => {
    const next = { ...hider.get(), ...patch };
    const locked = !followGps.get();
    if (next.spot && !!next.spot.locked !== locked) {
        next.spot = { ...next.spot, locked: locked || undefined };
    }
    hider.set(next);
};

export const setHiderEnabled = (enabled: boolean) => {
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
        coming = false;
        update({
            endgameStopped: false,
            endgameInside: {},
            ...(lock === "agreed" && moveUsed()),
        });
    }
    update({
        station,
        ...(moves && { gpsWrong: undefined, nearAnswered: false }),
    });
    if (moves) resumeFollowing();
    // GPS ran already, to find the stations around
    const last = filter.last();
    if (last && !hider.get().spot && Date.now() - last.at < SEEN_MS) {
        followFix(last);
    }
    return true;
};

/** So far from the fixed spot still counts as staying there, in metres. */
export const SPOT_TOLERANCE = 30;

/** A spot older than this has to be confirmed when the endgame starts. */
export const SPOT_FRESH_MS = 10 * 60_000;
/** The same for one which was to follow GPS, but saw none for a while. */
const FOLLOW_FRESH_MS = 2 * 60_000;

/**
 * A position chosen by hand locks the spot for this place; one from GPS, or the
 * same one confirmed, leaves the lock as it is. In the endgame each locks it.
 * False when it is fixed already and this is another one.
 */
export const setSpot = (
    lat: number,
    lng: number,
    /** Metres, if it is from GPS. */
    accuracy?: number,
) => {
    const old = hider.get().spot;
    const same = !!old && metres(old, { lat, lng }) < 1;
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
    const locks = running || (!same && accuracy === undefined);
    const followed = followGps.get();
    if (locks) setFollow(false);
    leftLock = null;
    lockedAway.set(0);
    // Where GPS sees me while I say that I am there
    const seen = whereSeen.get();
    // A warning which is on ends only by "My GPS is wrong", with its note
    const warned = isWarned();
    const noted = accuracy === undefined && handIsNoted({ lat, lng });
    const wrong =
        accuracy === undefined &&
        !warned &&
        seen &&
        Date.now() - seen.at < SEEN_MS &&
        metres(seen, { lat, lng }) > SPOT_TOLERANCE;
    update({
        gpsWrong: wrong ? { lat: seen.lat, lng: seen.lng } : undefined,
        ...(noted && seen && { handNoted: { lat: seen.lat, lng: seen.lng } }),
        ...(running && followed && { endgameLocked: true }),
        spot: {
            ...(same && old),
            lat,
            lng,
            updatedAt: Date.now(),
            ...(accuracy !== undefined && { accuracy }),
        },
        ...(running && !stays && { spotFixed: { lat, lng } }),
        ...(running && { endgameSeen: runningEndgame(hider.get())!.from }),
        ...(lock === "agreed" && !stays && moveUsed()),
    });
    if (noted) {
        raiseFlag(`hand-${Math.round(gameNow())}`, {
            title: "The hiders set their spot by hand, GPS showed another place",
            side: "hiders",
            by: "",
        });
    }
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
    gpsError.set(null);
    update({
        station: null,
        spot: null,
        endgameSpans: [],
        endgameStopped: false,
        endgameInside: {},
        endgameToldAt: undefined,
        spotFixed: undefined,
        gpsWrong: undefined,
        zoneAgreed: false,
        basisOverrides: {},
    });
    resumeFollowing();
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

/** Where to lock the spot in the endgame; null if the hider has to say it. */
const placeToFix = (): LatLng | null => {
    const state = hider.get();
    const { spot } = state;
    const inZone = (at: LatLng) =>
        metresOutsideZone(
            { ...state, spot: { ...at, updatedAt: 0 } },
            zoneRadius.get(),
            hidingRadiusUnits.get(),
        ) === 0;
    const now = Date.now();
    if (followGps.get()) {
        const place = stillness.place(now);
        if (place && place.accuracy <= EXACT_M && inZone(place)) return place;
        if (gpsView.get().state === "poor" || place) return null;
    }
    // An older one, or one from before a move, is asked for first
    const fresh =
        !!spot &&
        now - spot.updatedAt <=
            (followGps.get() ? FOLLOW_FRESH_MS : SPOT_FRESH_MS);
    return fresh &&
        (spot.accuracy ?? 0) <= POOR_M &&
        inZone(spot) &&
        // GPS says the hider is not at the locked one
        !leftLock
        ? spot
        : null;
};

/** For the endgame, which has begun: the spot is locked, and stays. */
const fixSpot = (at: LatLng) => {
    const { spot } = hider.get();
    const { lat, lng } = at;
    const followed = followGps.get();
    // First, as a fixed spot which still follows is locked by this too
    setFollow(false);
    update({
        spotFixed: { lat, lng },
        spot: {
            ...spot,
            lat,
            lng,
            updatedAt: spot && at === spot ? spot.updatedAt : Date.now(),
        },
        ...(followed && { endgameLocked: true }),
    });
};

const openSpan = (by: "auto" | "hand") => {
    if (runningEndgame(hider.get())) return;
    stampSeen();
    const from = Math.round(gameNow());
    const place = placeToFix();
    update({
        spotFixed: undefined,
        endgameLocked: false,
        endgame: "auto",
        endgameSpans: [
            ...(hider.get().endgameSpans ?? []),
            { from, to: null, by },
        ],
    });
    if (place) fixSpot(place);
};

const closeSpan = () => {
    if (!runningEndgame(hider.get())) return;
    stampSeen();
    const to = Math.round(gameNow());
    const { endgameLocked } = hider.get();
    update({
        spotFixed: undefined,
        endgameLocked: false,
        endgameSpans: hider
            .get()
            .endgameSpans!.map((span) =>
                span.to === null ? { ...span, to } : span,
            ),
    });
    // The hider may move again, as before
    if (endgameLocked && followPaused.get()) setFollow(true);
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

/** "auto" follows the seekers, "on" lasts, "off" until they left. */
export type EndgameMode = "auto" | "on" | "off";

export const endgameMode = (state: HiderState): EndgameMode =>
    runningEndgame(state)?.by === "hand"
        ? "on"
        : state.endgameStopped
          ? "off"
          : "auto";

/** Whether there is anything to switch off. */
export const endgameCanStop = (state: HiderState) =>
    !!runningEndgame(state) ||
    Object.keys(state.endgameInside ?? {}).length > 0;

export const setEndgameMode = (mode: EndgameMode) => {
    if (mode === "off") return stopEndgame();
    const span = runningEndgame(hider.get());
    // It goes on: what was asked in it keeps its place
    const handOver = (by: EndgameSpan["by"]) =>
        update({
            endgameSpans: hider
                .get()
                .endgameSpans!.map((x) => (x.to === null ? { ...x, by } : x)),
        });
    if (mode === "on") {
        if (span) handOver("hand");
        else startEndgame();
        return;
    }
    update({ endgameStopped: false });
    const inside = Object.keys(hider.get().endgameInside ?? {}).length > 0;
    if (!span) watchSeekers();
    else if (inside) handOver("auto");
    else closeSpan();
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
            onMove:
                spotLock() === "locked" || !followGps.get()
                    ? undefined
                    : (lat, lng) => {
                          const noted = handIsNoted({ lat, lng });
                          if (setSpot(lat, lng) && noted) {
                              toast.info(HAND_NOTED, { toastId: "hand-noted" });
                          }
                      },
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

/** Whether GPS still says what it did when the hider said that it is wrong. */
const saidToBeThere = (here: LatLng, accuracy: number, zone = false) => {
    const { gpsWrong } = hider.get();
    return (
        !!gpsWrong &&
        (!zone || !!gpsWrong.zone) &&
        metres(gpsWrong, here) <= Math.max(SPOT_TOLERANCE, accuracy)
    );
};

/** Only on this phone: that a hider must not move tells of the endgame. */
const checkSpot = (here: LatLng, accuracy: number) => {
    const { spotFixed } = hider.get();
    if (!spotFixed || spotLock() !== "locked") return backAtSpot();
    const gap = metres(spotFixed, here);
    if (gap <= SPOT_TOLERANCE || saidToBeThere(here, accuracy)) {
        return backAtSpot();
    }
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

const zoneMetres = () =>
    turf.convertLength(zoneRadius.get(), hidingRadiusUnits.get(), "meters");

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
    const zone = zoneMetres();
    if (!atSpot && !(zone > 0)) return backInPlace();
    const gap = atSpot ? metres(spotFixed, here) : metres(station, here) - zone;
    const allowed = atSpot ? SPOT_TOLERANCE : ZONE_TOLERANCE;
    if (gap <= allowed || saidToBeThere(here, accuracy, !atSpot)) {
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

/**
 * "My GPS is wrong": the hider is where they should be. What GPS says now
 * counts as being there, but any other place is warned of again. Both sides
 * find in the round notes that it was said, and nothing else. The words are the
 * same for the zone and the spot.
 */
export const gpsIsWrong = () => {
    const seen = whereSeen.get();
    if (!seen) return;
    if (gpsNoteDue.get() && (isWarned() || awayFromZone.get() > 0)) {
        raiseFlag(`gps-${Math.round(gameNow())}`, {
            title: "The hiders said their GPS was wrong",
            side: "hiders",
            by: "",
        });
    }
    update({ gpsWrong: { lat: seen.lat, lng: seen.lng, zone: true } });
    leftLock = null;
    lockedAway.set(0);
    backAtSpot();
    backInPlace();
};

/* My own lock outside of the endgame. Only this phone knows of it. */

/** Why locking is a good idea now. */
export type LockAdvice =
    /** Not moved for `STILL_MS`. */
    | { why: "still" }
    /** Seekers are near; metres to the border of the zone. */
    | { why: "near"; metres: number };
export const lockAdvice = atom<LockAdvice | null>(null);
/** Whether that is as the hider has not moved for a while. */
export const lockOffer = computed(
    lockAdvice,
    (advice) => advice?.why === "still",
);
/** Metres between me and my locked spot, once I left it for good; else 0. */
export const lockedAway = atom(0);
/** So long away, it is no longer the GPS. */
export const LEFT_LOCK_MS = 30_000;
let leftLock: { since: number; fixes: number } | null = null;

let filter = newFilter();
const stillness = newStillness();
/** The stay for which the hider said no, by its start. */
let declined: number | null = null;

/** Seekers this near to the border come close: the radius of the zone, but at
 *  least this many metres. */
export const NEAR_M = 500;
/** Whether seekers came near and did not go far away since. */
let coming = false;
/** So many times as far they are gone again, and the next time is news. */
const GONE_FACTOR = 1.5;

/** For following and locking: nothing holds the spot but the hider. */
const mayLock = (state: HiderState) =>
    state.enabled &&
    !!state.station &&
    (followGps.get() || !state.spot) &&
    !runningEndgame(state);

/** Metres from the border to the nearest seeker; null without a fresh one. */
const nearestSeeker = ({ station }: HiderState) => {
    if (!station || !room.get()) return null;
    const now = serverNow();
    const all = players
        .get()
        .filter(
            (p) =>
                !p.isMe &&
                p.role === "seeker" &&
                p.location &&
                now - p.location.at < LOCATION_FRESH_MS,
        )
        .map((p) => metres(station, p.location!));
    if (!all.length) return null;
    return Math.max(0, Math.min(...all) - zoneMetres());
};

/** Null while no seekers are near, or that was answered already. */
const weighNear = (state: HiderState): LockAdvice | null => {
    // They do not come before that, and stand still in a pause
    const clock = gameClock.get();
    if (
        (clock && phaseOf(clock, gameNow()) !== "seeking") ||
        isPaused(clock, gameNow())
    ) {
        return null;
    }
    const gap = nearestSeeker(state);
    // Unknown is neither near nor gone
    if (gap === null) return null;
    const near = Math.max(NEAR_M, zoneMetres());
    if (gap > near * GONE_FACTOR) {
        coming = false;
        if (state.nearAnswered) update({ nearAnswered: false });
        return null;
    }
    if (gap <= near) coming = true;
    return coming && !state.nearAnswered
        ? { why: "near", metres: Math.round(gap / 10) * 10 }
        : null;
};
const weighOffer = () => {
    const state = hider.get();
    const free = mayLock(state);
    const near = weighNear(state);
    const since = stillness.since();
    const still =
        !!state.spot &&
        since !== null &&
        since !== declined &&
        Date.now() - since >= STILL_MS;
    const next: LockAdvice | null = !free
        ? null
        : (near ?? (still ? { why: "still" } : null));
    if (!_.isEqual(next, lockAdvice.get())) lockAdvice.set(next);
};

/** Each reason is given once: for this stay, and for this approach. */
const answerAdvice = () => {
    declined = stillness.since();
    if (coming && !hider.get().nearAnswered) update({ nearAnswered: true });
};

export const declineLock = () => {
    answerAdvice();
    weighOffer();
};

/**
 * Locks the spot, at a mean of where GPS saw me here and not at its latest
 * position. The same as switching off "Follow GPS" for this hiding place.
 */
export const lockSpot = () => {
    answerAdvice();
    if (!followGps.get()) return weighOffer();
    const { spot } = hider.get();
    const place = stillness.place(Date.now());
    leftLock = null;
    lockedAway.set(0);
    if (spot && place && spotLock() === "free") {
        update({ spot: { ...spot, ...place, updatedAt: Date.now() } });
    }
    setFollow(false);
};

/** The same as switching on "Follow GPS". False while the endgame holds it. */
export const unlockSpot = () => {
    if (spotLock() !== "free") return false;
    declined = stillness.since();
    leftLock = null;
    lockedAway.set(0);
    update({ gpsWrong: undefined });
    followGps.set(true);
    const last = filter.last();
    if (last && Date.now() - last.at < 15_000) followFix(last);
    else lookNow?.();
    return true;
};

const checkLock = (spot: LatLng, fix: GpsFix) => {
    const gap = metres(spot, fix);
    const said = saidToBeThere(fix, fix.accuracy);
    if (said || gap - fix.accuracy <= SPOT_TOLERANCE) {
        // Rough positions tell neither that I left nor that I am back
        if (said || gap <= Math.max(SPOT_TOLERANCE, fix.accuracy)) {
            leftLock = null;
            if (lockedAway.get()) lockedAway.set(0);
            return true;
        }
        return false;
    }
    leftLock ??= { since: fix.at, fixes: 0 };
    leftLock.fixes++;
    if (leftLock.fixes > 1 && fix.at - leftLock.since >= LEFT_LOCK_MS) {
        lockedAway.set(Math.round(gap / 10) * 10);
    }
    return false;
};

/** Moves the spot along, unless it is fixed or locked. */
const followFix = (fix: GpsFix, rough = false) => {
    const { lat, lng, accuracy, at } = fix;
    const state = hider.get();
    const { spot } = state;
    const fixed = spotLock() !== "free";
    // Ignore jitter, but keep the "updated" time honest
    const refresh = () => {
        if (spot && at - spot.updatedAt > 10_000) {
            update({ spot: { ...spot, updatedAt: at } });
        }
    };
    if (spot && fixed) {
        if (metres(spot, fix) < SPOT_TOLERANCE) refresh();
        return;
    }
    if (!followGps.get()) {
        if (spot && checkLock(spot, fix)) refresh();
        return;
    }
    // The endgame waited for this
    if (runningEndgame(state) && !state.spotFixed && accuracy <= EXACT_M) {
        const place = placeToFix();
        if (place) return fixSpot(place);
    }
    const near =
        rough || accuracy < (spot?.accuracy ?? 0)
            ? 5
            : Math.max(5, Math.min(accuracy / 2, 15));
    if (spot && metres(spot, fix) < near) return refresh();
    update({
        spot: { lat, lng, updatedAt: at, accuracy },
        // While a curse lets the hiders move in the endgame
        ...(state.spotFixed &&
            accuracy <= SPOT_TOLERANCE && { spotFixed: { lat, lng } }),
    });
};

/** The latest position, however rough. It stays in memory and on this phone. */
export const whereSeen = atom<GpsFix | null>(null);
/** An older one says nothing about now. */
export const SEEN_MS = 60_000;

/** Before the hiding time ends, GPS may show that I am in my zone. */
const noteZone = ({ accuracy, ...here }: GpsFix) => {
    const { station, zoneConfirmed } = hider.get();
    const end = hideEnd(gameClock.get(), gameNow());
    if (!station || !end || zoneConfirmed === end.key) return;
    if (end.left > stepsFor(end.total).popup || accuracy > POOR_M) return;
    if (metres(station, here) > zoneMetres()) return;
    update({ zoneConfirmed: end.key });
};

const spotFixedOrSpot = () => hider.get().spotFixed ?? hider.get().spot;

/* What the round notes tell of a spot set by hand */

const isWarned = () => awayFromSpot.get() > 0 || !!awayWarning.get();

/** Whether GPS still shows the place of which the notes told already. */
const atNoted = (noted: LatLng | undefined, fix: GpsFix) =>
    !!noted && metres(noted, fix) <= EXACT_M + fix.accuracy;

/** GPS which speaks against a spot set by hand elsewhere, if that is noted. */
const speakingGps = () => {
    const seen = whereSeen.get();
    return seen &&
        Date.now() - seen.at < SEEN_MS &&
        seen.accuracy <= EXACT_M &&
        takesFlags.get() &&
        // Planning ahead is normal, also with the Move card
        phaseOf(gameClock.get(), gameNow()) === "seeking" &&
        !movingNow() &&
        !atNoted(hider.get().handNoted, seen)
        ? seen
        : null;
};

/** Whether a spot set there by hand goes into the round notes. */
export const handIsNoted = (at: LatLng) => {
    const seen = speakingGps();
    return !!seen && metres(seen, at) > SPOT_TOLERANCE + seen.accuracy;
};

/** Whether one far from GPS would, for the text before a place is chosen. */
export const handMayBeNoted = computed(
    [whereSeen, takesFlags, gameClock, hider, second],
    () => !!speakingGps(),
);

export const HAND_NOTED =
    "GPS shows another place. This goes into Round notes. The seekers can see it.";
export const HAND_MAY_BE_NOTED =
    "If GPS shows another place, this goes into Round notes. The seekers can see it.";

/** Whether "My GPS is wrong" does. Not after a note of a spot set by hand
 *  while GPS showed the same place, which says it already. */
export const gpsNoteDue = computed(
    [takesFlags, hider, whereSeen],
    (takes, { handNoted }, seen) =>
        takes && !(seen && atNoted(handNoted, seen)),
);

/** What GPS does, for the hider's own screen. */
export const gpsView = atom<GpsView>({
    state: "off",
    at: null,
    accuracy: null,
});

/** A GPS position moves the spot, or during the endgame only checks it. */
export const takeFix = (here: LatLng, accuracy = 0) => {
    // The rules go by every position, with their own patience for noise
    checkSpot(here, accuracy);
    checkPlace(here, accuracy);
    const fix: GpsFix = { ...here, accuracy, at: Date.now() };
    const worth = filter.take(fix);
    if (worth !== "jump") {
        whereSeen.set(fix);
        const { gpsWrong, station } = hider.get();
        // It works again
        const at = spotFixedOrSpot();
        if (
            gpsWrong &&
            accuracy <= SPOT_TOLERANCE &&
            !saidToBeThere(fix, accuracy) &&
            ((at && metres(at, fix) <= SPOT_TOLERANCE) ||
                (!at && station && metres(station, fix) <= zoneMetres()))
        ) {
            update({ gpsWrong: undefined });
        }
        const { handNoted } = hider.get();
        if (
            handNoted &&
            at &&
            accuracy <= SPOT_TOLERANCE &&
            metres(at, fix) <= SPOT_TOLERANCE &&
            !atNoted(handNoted, fix)
        ) {
            update({ handNoted: undefined });
        }
        noteZone(fix);
    }
    if (worth === "good") {
        gpsView.set({ state: "good", at: fix.at, accuracy });
        stillness.take(fix);
    } else if (worth === "poor") {
        gpsView.set({ ...gpsView.get(), state: "poor", accuracy });
    }
    // Before that, GPS only finds the stations around
    if (hider.get().station) {
        const { spot } = hider.get();
        const old = spot ? (spot.accuracy ?? 0) : Infinity;
        // A rough one only if there is none, or one which is rougher still
        const helps =
            worth === "poor" &&
            followGps.get() &&
            accuracy <= ROUGHEST_M &&
            old > POOR_M &&
            accuracy < old;
        if (worth === "good" || helps) followFix(fix, helps);
    }
    weighOffer();
    return worth;
};

/** Whether the browser gives the position without asking first. */
const gpsAllowed = atom(false);
const askWhetherAllowed = () => {
    if (typeof navigator === "undefined") return;
    navigator.permissions
        ?.query({ name: "geolocation" })
        .then((status) => {
            const look = () => {
                gpsAllowed.set(status.state === "granted");
                // Allowed again after it was blocked
                if (gpsAllowed.get() && gpsView.get().state === "blocked") {
                    wakeGps?.();
                }
            };
            look();
            status.onchange = look;
        })
        // Some browsers don't know it; then only following checks the spot
        .catch(() => {});
};

/**
 * Whether GPS runs: to follow me, or to check that I stay where I hide. Not
 * before there is a station, so that nobody is asked for it too early.
 */
export const watchesGps = computed(
    [
        hider,
        followGps,
        followPaused,
        gpsAllowed,
        spotState,
        zoneState,
        gameClock,
        stationReminder,
        hideEndNow,
    ],
    (
        { enabled, station },
        follow,
        paused,
        allowed,
        spot,
        zone,
        clock,
        reminder,
        end,
    ) =>
        (enabled &&
            !!station &&
            (follow || paused) &&
            clock?.foundAt == null) ||
        (allowed && (isFixed(spot) || isFixed(zone))) ||
        // For the stations around, and whether I am in my zone in time
        (allowed &&
            enabled &&
            (!!reminder ||
                (!!station &&
                    !!end &&
                    end.left > 0 &&
                    end.left <= stepsFor(end.total).popup))),
);

/** The edge of a zone does not need the battery which a spot does. */
const gpsMode = computed(
    [watchesGps, followGps, followPaused, spotState, zoneState],
    (watch, follow, paused, spot, zone) =>
        !watch
            ? "off"
            : follow || paused || isFixed(spot) || !isFixed(zone)
              ? "exact"
              : "rough",
);

const BLOCKED =
    "Location access is blocked. Allow it in your browser settings.";
const LOST = "No GPS signal right now. Your last spot is kept.";
/** Without news for so long, GPS is asked: a phone which lies still may
 *  report nothing. */
const QUIET_MS = 10_000;
/** And then the watch itself is started again, as phones may drop it. */
const DEAD_MS = 45_000;
const LOOK_MS = 15_000;

/** Asks for a position now; undefined while GPS is not in use. */
let lookNow: (() => void) | undefined;
/** Starts anew, as when the app comes back to the front. */
let wakeGps: ((force?: boolean) => void) | undefined;

const isHidden = () => typeof document !== "undefined" && document.hidden;

const watchGps = (exact: boolean) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
        gpsError.set("This device has no GPS. Tap the map or paste instead.");
        setFollow(false);
        return undefined;
    }
    const { geolocation } = navigator;
    const quiet = exact ? QUIET_MS : 60_000;
    let id: number | null = null;
    let stopped = false;
    let blocked = false;
    let startedAt = 0;
    let seenAt = 0;
    let lookingUntil = 0;
    let beatAt = Date.now();

    const drop = () => {
        if (id !== null) geolocation.clearWatch(id);
        id = null;
    };
    const onFix = ({ coords }: GeolocationPosition) => {
        if (stopped) return;
        seenAt = Date.now();
        blocked = false;
        gpsError.set(null);
        const worth = takeFix(
            { lat: coords.latitude, lng: coords.longitude },
            coords.accuracy,
        );
        // Another one soon tells whether it was a jump
        if (worth === "jump") setTimeout(look, 1000);
    };
    const onError = (error: GeolocationPositionError) => {
        // In the background phones refuse for no reason; `wake` asks again
        if (stopped || isHidden()) return;
        if (error.code === 1) {
            blocked = true;
            drop();
            gpsError.set(BLOCKED);
            gpsView.set({ ...gpsView.get(), state: "blocked" });
        } else if (Date.now() - seenAt >= quiet + LOOK_MS) {
            gpsError.set(LOST);
            gpsView.set({ ...gpsView.get(), state: "lost" });
        }
    };
    const start = () => {
        drop();
        startedAt = Date.now();
        const mine = geolocation.watchPosition(onFix, onError, {
            enableHighAccuracy: exact,
            maximumAge: exact ? 0 : 30_000,
        });
        // Refused at once, before the number was known
        if (blocked || stopped) geolocation.clearWatch(mine);
        else id = mine;
    };
    const look = () => {
        const now = Date.now();
        if (stopped || blocked || isHidden() || now < lookingUntil) return;
        lookingUntil = now + LOOK_MS + 1000;
        const done = () => (lookingUntil = 0);
        geolocation.getCurrentPosition(
            (position) => {
                done();
                onFix(position);
            },
            (error) => {
                done();
                onError(error);
            },
            { enableHighAccuracy: exact, maximumAge: 0, timeout: LOOK_MS },
        );
    };
    const restart = () => {
        if (stopped || isHidden()) return;
        blocked = false;
        lookingUntil = 0;
        filter.restart();
        start();
        look();
    };
    const wake = (force = false) => {
        if (force) return restart();
        if (stopped || isHidden()) return;
        // Both events of coming back
        if (id !== null && Date.now() - startedAt < 1000) return;
        // Asking again must not nag with the browser's question
        if (!blocked || !navigator.permissions) return restart();
        navigator.permissions
            .query({ name: "geolocation" })
            .then(({ state }) => {
                if (state === "granted") restart();
            })
            .catch(restart);
    };
    const beat = setInterval(() => {
        const now = Date.now();
        // The phone slept
        const slept = now - beatAt > QUIET_MS + 20_000;
        beatAt = now;
        if (blocked || isHidden()) return;
        const age = now - Math.max(seenAt, startedAt);
        if (slept || (age >= DEAD_MS && exact)) restart();
        else if (age >= quiet) look();
    }, QUIET_MS);

    const back = () => wake();
    const events = ["visibilitychange", "pageshow"] as const;
    const target = (event: string) =>
        event === "pageshow" ? globalThis : document;
    if (typeof document !== "undefined") {
        events.forEach((e) => target(e).addEventListener?.(e, back));
    }
    gpsView.set({ ...gpsView.get(), state: "searching" });
    start();
    lookNow = look;
    wakeGps = wake;

    return () => {
        stopped = true;
        drop();
        clearInterval(beat);
        if (typeof document !== "undefined") {
            events.forEach((e) => target(e).removeEventListener?.(e, back));
        }
        lookNow = undefined;
        wakeGps = undefined;
        gpsView.set({ ...gpsView.get(), state: "off" });
    };
};

/** Asks GPS once, from a tap: a position, or what went wrong. */
const askGps = async (): Promise<GpsFix | string> => {
    const last = filter.last();
    if (last && Date.now() - last.at < 3000) return last;
    if (typeof navigator === "undefined" || !navigator.geolocation) {
        return "This device has no GPS.";
    }
    try {
        const { coords } = await new Promise<GeolocationPosition>(
            (resolve, reject) =>
                navigator.geolocation.getCurrentPosition(resolve, reject, {
                    enableHighAccuracy: true,
                    maximumAge: 0,
                    timeout: 20_000,
                }),
        );
        const fix = {
            lat: coords.latitude,
            lng: coords.longitude,
            accuracy: coords.accuracy,
            at: Date.now(),
        };
        whereSeen.set(fix);
        // It works, so following does too
        if (gpsView.get().state === "blocked") wakeGps?.(true);
        return fix;
    } catch (error) {
        return (error as GeolocationPositionError).code === 1
            ? BLOCKED
            : "No GPS position. Try again or tap on the map.";
    }
};

/** Only to know what is around; gives back what went wrong. */
export const findMe = async (): Promise<string | null> => {
    const found = await askGps();
    return typeof found === "string" ? found : null;
};

/**
 * One tap: my spot is where GPS sees me now. It follows GPS or stays locked, as
 * before. Gives back what went wrong; a very rough position does not replace a
 * spot.
 */
export const spotFromGps = async (): Promise<string | null> => {
    const { station } = hider.get();
    const fix = await askGps();
    if (typeof fix === "string") return fix;
    const { spot, station: now } = hider.get();
    // The place may have been removed while GPS was searching
    if (station && !now) return null;
    const { lat, lng, accuracy } = fix;
    if (
        accuracy >
        (spot && (spot.accuracy ?? 0) <= POOR_M ? POOR_M : ROUGHEST_M)
    ) {
        return `GPS is only good to ${formatDistance({ value: Math.round(accuracy), unit: "meters" })} here${spot ? ", so your spot is kept" : ""}. Set it on the map, or allow the exact location for your browser.`;
    }
    if (accuracy <= POOR_M) filter.trust(fix);
    setSpot(lat, lng, accuracy);
    return null;
};

/** What the endgame needs from the hider before the spot is fixed. */
export type SpotDoubt =
    /** Not set yet. */
    | "none"
    /** GPS is too rough to tell. */
    | "poor"
    /** GPS says that I left the spot which I had locked. */
    | "away"
    /** The last position is too long ago. */
    | "old"
    /** It lies outside of the zone. */
    | "outside"
    /** The hider wants to correct it. */
    | "correct";

/** The hider said that the endgame locked the wrong spot, by its start. */
const correcting = atom<number | null>(null);
/** GPS may still find it by itself. */
const FIND_MS = 20_000;

/** Null unless an endgame runs whose spot is not fixed yet. */
export const spotDoubt = computed(
    [hider, followGps, gpsView, lockedAway, correcting, second, gameClock],
    (state, follow, gps, away, wrong): SpotDoubt | null => {
        const span = runningEndgame(state);
        if (!state.enabled || !state.station || !span || state.spotFixed) {
            return null;
        }
        if (wrong === span.from) return "correct";
        const waits =
            follow &&
            (gps.state === "searching" || gps.state === "good") &&
            gameNow() - span.from < FIND_MS;
        if (waits) return null;
        if (!state.spot) return gps.state === "poor" ? "poor" : "none";
        if (metresOutsideZone(state, zoneRadius.get(), hidingRadiusUnits.get()))
            return "outside";
        if (away > 0 || leftLock) return "away";
        return gps.state === "poor" ? "poor" : "old";
    },
);

/**
 * "This is my spot", after the endgame locked it. From then on only the seekers
 * can allow another one.
 */
export const acceptSpot = () => {
    const span = runningEndgame(hider.get());
    if (span) update({ endgameSeen: span.from });
};

/** "Correct it": only until it was accepted. Then `spotDoubt` asks for it. */
export const correctSpot = () => {
    const state = hider.get();
    const span = runningEndgame(state);
    if (!span || state.endgameSeen === span.from) return false;
    correcting.set(span.from);
    update({ spotFixed: undefined });
    return true;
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
    filter = newFilter();
    stillness.reset();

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
        // Also when the endgame starts or the place is removed
        ...[hider, followGps, players, clockTick, gameClock].map((store) =>
            (store as { listen: (run: () => void) => () => void }).listen(
                () => {
                    const { spot } = hider.get();
                    if ((!spot || followGps.get()) && lockedAway.get()) {
                        leftLock = null;
                        lockedAway.set(0);
                    }
                    weighOffer();
                },
            ),
        ),
        zoneState.listen((state) => {
            if (!isFixed(state)) backInPlace();
        }),
        spotState.listen((state) => {
            if (!isFixed(state)) backAtSpot();
            // Such as when the curse which let me move is over
            else if (followGps.get()) fixSpot(hider.get().spotFixed!);
            draw();
        }),
    ];
    askWhetherAllowed();
    // From before a lock was the same as not following
    if (hider.get().spot) update({});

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
