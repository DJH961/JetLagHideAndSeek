/**
 * A thermometer in two sends. The start is kept as record `q:travel-<key>`; the
 * question stays a draft of the seekers until they send the end.
 */
import * as turf from "@turf/turf";

import { aimOf, isParked, metersBetween, type Place } from "@/lib/aim";
import { questions, updateQuestionData } from "@/lib/context";
import type { Distance } from "@/lib/edition";
import { bannedBy } from "@/lib/game/curseEffects";
import {
    askOf,
    asks,
    blockedNow,
    dueHooks,
    gameNow,
    houseRules,
    queue,
    queueWaitsUntil,
    replies,
    replyOf,
    travels,
    unqueue,
    writeRecords,
} from "@/lib/game/ledger";
import { isVetoed, type Request, type Travel } from "@/lib/game/model";
import { subjectOf } from "@/lib/game/rules";
import { commitPinMove } from "@/lib/pinMove";
import { LOCATION_FRESH_MS, stageOf } from "@/lib/share/gameRoom";
import { room, submitQuestion } from "@/lib/share/roomSession";
import { currentFix } from "@/lib/share/seekerLocation";
import type { Question, ThermometerQuestion } from "@/maps/schema";

const draftOf = (key: number) => {
    const question = questions.get().find((q) => q.key === key);
    return question?.id === "thermometer" && stageOf(question) === "draft"
        ? (question as Question & { id: "thermometer" })
        : undefined;
};

export const travelOf = (key: number) =>
    travels.get().find((t) => t.key === key);

/** Whether asking this draft means sending the start of a thermometer. */
export const startsTravel = (key: number) =>
    !!room.get() && !!draftOf(key) && !travelOf(key);

const metersOf = ({ value, unit }: Distance) =>
    turf.convertLength(value, unit, "meters");

/** Metres still missing to the chosen distance; 0 once it is reached. */
export const metersShort = (
    travel: Pick<Travel, "from" | "distance">,
    end: Place,
) => {
    const short = metersOf(travel.distance) - metersBetween(travel.from, end);
    // Nobody can stand more exactly than this
    return short > 1 ? Math.round(short) : 0;
};

/** In the unit of the chosen distance. */
export const asDistance = (meters: number, like: Distance): Distance => ({
    value: turf.convertLength(meters, "meters", like.unit),
    unit: like.unit,
});

export const shareTravelled = (travel: Travel, end: Place) =>
    Math.min(1, metersBetween(travel.from, end) / metersOf(travel.distance));

/**
 * Where the thermometer ends: the end pin if it was moved since the start,
 * else where the seekers are now. Never the aim: with neither it is not
 * `known`.
 */
export const endOfTravel = (
    data: ThermometerQuestion,
): Place & { live: boolean; known: boolean } => {
    const moved = !isParked(data);
    const fix = currentFix();
    return !moved && fix && Date.now() - fix.at < LOCATION_FRESH_MS
        ? { lat: fix.lat, lng: fix.lng, live: true, known: true }
        : { lat: data.latB, lng: data.lngB, live: false, known: moved };
};

/** Sends the start. Whether asking is allowed is for the caller to check. */
export const startTravel = (key: number) => {
    if (!startsTravel(key)) return false;
    commitPinMove();
    const { data } = draftOf(key)!;
    if (!data.distance) return false;
    updateQuestionData(key, {
        // A metre east: nothing is travelled yet
        latB: data.latA,
        lngB: data.lngA + 0.00001,
        endAtStart: { lat: data.latB, lng: data.lngB },
    });
    writeRecords(
        {
            [`q:travel-${key}`]: {
                key,
                from: { lat: data.latA, lng: data.lngA },
                distance: data.distance,
                at: Math.round(gameNow()),
            } satisfies Travel,
        },
        { soon: true },
    );
    return true;
};

export const cancelTravel = (key: number) => {
    // First, so that no phone takes the plan for the end of this travel
    writeRecords({ [`q:travel-${key}`]: null }, { soon: true });
    const aim = draftOf(key) && aimOf(draftOf(key)!.data);
    updateQuestionData(key, {
        ...(aim && { latB: aim.lat, lngB: aim.lng }),
        endAtStart: undefined,
    });
};

/** Puts the question to the hiders; allowed whatever else is going on. */
export const sendEnd = (key: number) => {
    const travel = travelOf(key);
    if (!travel || !draftOf(key)) return false;
    commitPinMove();
    const end = endOfTravel(draftOf(key)!.data);
    if (!end.known) return false;
    updateQuestionData(key, {
        latA: travel.from.lat,
        lngA: travel.from.lng,
        latB: end.lat,
        lngB: end.lng,
        distance: travel.distance,
        // Where they wanted to go is not for the hiders
        endAtStart: undefined,
    });
    if (!submitQuestion(key)) return false;
    writeRecords({ [`q:travel-${key}`]: null }, { soon: true });
    return true;
};

/** For hiders: metres a sent thermometer is short of its distance; else 0. */
export const shortOfAsked = (question: Question) => {
    if (question.id !== "thermometer" || !question.data.distance) return 0;
    const { latA, lngA, latB, lngB, distance } = question.data;
    return metersShort(
        { from: { lat: latA, lng: lngA }, distance },
        { lat: latB, lng: lngB },
    );
};

/**
 * The hiders turn down a thermometer which is too short. It costs nothing and
 * gives no cards: the seekers travel on from the same start.
 */
export const rejectShort = (key: number) => {
    const question = questions.get().find((q) => q.key === key);
    const ask = askOf(key);
    if (!room.get() || !ask || replyOf(key)) return false;
    if (question?.id !== "thermometer" || stageOf(question) !== "submitted") {
        return false;
    }
    const short = shortOfAsked(question);
    if (!short) return false;
    const { latA, lngA, distance } = question.data;
    const at = Math.round(gameNow());
    writeRecords(
        {
            // First, so that the way is known when the question comes back
            [`q:travel-${key}`]: {
                key,
                from: { lat: latA, lng: lngA },
                distance: distance!,
                at,
            } satisfies Travel,
            [`q:request-back-${key}`]: {
                id: `back-${key}`,
                type: "delete",
                back: true,
                short,
                key,
                label: ask.label,
                by: "hiders",
                at,
                state: "agreed",
            } satisfies Request,
        },
        { soon: true },
    );
    return true;
};

/** A start which had to wait goes out here, before the queue would submit it. */
dueHooks.push((now) => {
    const next = queue.get();
    if (!next || next.photo || !room.get() || !draftOf(next.key)) return;
    if (blockedNow(now, next.key)) return;
    // The minute between queued questions; one drawn at random blocks others
    if (queueWaitsUntil(now) !== null && !blockedNow(now)) return;
    unqueue();
    const subject = subjectOf(draftOf(next.key)!);
    // A curse may have banned it while it waited
    if (bannedBy(subject)) return;
    if (!isVetoed(subject, asks.get(), replies.get(), houseRules.get())) {
        startTravel(next.key);
    }
});
