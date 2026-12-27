/**
 * A thermometer in two sends. The start is kept as record `q:travel-<key>`; the
 * question stays a draft of the seekers until they send the end.
 */
import * as turf from "@turf/turf";

import { questions, updateQuestionData } from "@/lib/context";
import type { Distance } from "@/lib/edition";
import {
    asks,
    blockedNow,
    dueHooks,
    gameNow,
    houseRules,
    queue,
    replies,
    travels,
    unqueue,
    writeRecords,
} from "@/lib/game/ledger";
import { isVetoed, type Travel } from "@/lib/game/model";
import { subjectOf } from "@/lib/game/rules";
import { commitPinMove } from "@/lib/pinMove";
import { LOCATION_FRESH_MS, stageOf } from "@/lib/share/gameRoom";
import { room, submitQuestion } from "@/lib/share/roomSession";
import { currentFix } from "@/lib/share/seekerLocation";
import type { Question, ThermometerQuestion } from "@/maps/schema";

export interface Place {
    lat: number;
    lng: number;
}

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

export const metersBetween = (from: Place, to: Place) =>
    turf.distance([from.lng, from.lat], [to.lng, to.lat], {
        units: "meters",
    });

const metersOf = ({ value, unit }: Distance) =>
    turf.convertLength(value, unit, "meters");

/** Metres still missing to the chosen distance; 0 once it is reached. */
export const metersShort = (travel: Travel, end: Place) => {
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
 * else where the seekers are now, else the pin.
 */
export const endOfTravel = (
    data: ThermometerQuestion,
): Place & { live: boolean } => {
    const moved =
        !!data.endAtStart &&
        (data.latB !== data.endAtStart.lat ||
            data.lngB !== data.endAtStart.lng);
    const fix = currentFix();
    return !moved && fix && Date.now() - fix.at < LOCATION_FRESH_MS
        ? { lat: fix.lat, lng: fix.lng, live: true }
        : { lat: data.latB, lng: data.lngB, live: false };
};

/** Sends the start. Whether asking is allowed is for the caller to check. */
export const startTravel = (key: number) => {
    if (!startsTravel(key)) return false;
    commitPinMove();
    const { data } = draftOf(key)!;
    if (!data.distance) return false;
    // A metre east: nothing is travelled yet
    const end = { lat: data.latA, lng: data.lngA + 0.00001 };
    updateQuestionData(key, {
        latB: end.lat,
        lngB: end.lng,
        endAtStart: end,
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

export const cancelTravel = (key: number) =>
    writeRecords({ [`q:travel-${key}`]: null }, { soon: true });

/** Puts the question to the hiders; allowed whatever else is going on. */
export const sendEnd = (key: number) => {
    const travel = travelOf(key);
    if (!travel || !draftOf(key)) return false;
    commitPinMove();
    const end = endOfTravel(draftOf(key)!.data);
    updateQuestionData(key, {
        latA: travel.from.lat,
        lngA: travel.from.lng,
        latB: end.lat,
        lngB: end.lng,
        distance: travel.distance,
    });
    if (!submitQuestion(key)) return false;
    writeRecords({ [`q:travel-${key}`]: null }, { soon: true });
    return true;
};

/** A start which had to wait goes out here, before the queue would submit it. */
dueHooks.push((now) => {
    const next = queue.get();
    if (!next || next.photo || !room.get() || !draftOf(next.key)) return;
    if (blockedNow(now, next.key)) return;
    unqueue();
    const subject = subjectOf(draftOf(next.key)!);
    if (!isVetoed(subject, asks.get(), replies.get(), houseRules.get())) {
        startTravel(next.key);
    }
});
