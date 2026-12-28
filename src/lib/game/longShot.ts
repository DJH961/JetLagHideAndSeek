/**
 * Curse of the Long Shot: the seekers learn that the hiders are inside a circle
 * and guess their station. A hider's phone says right or wrong and nothing
 * else. Without a right guess in time the seekers are frozen; the curse ends by
 * itself after that, so nothing has to be written for a missing guess.
 */
import * as turf from "@turf/turf";

import { questions } from "@/lib/context";
import { hider, type HiderState } from "@/lib/hider";
import type { StationPlace } from "@/maps/api";
import { extractStationName } from "@/maps/geo-utils";
import { questionSchema } from "@/maps/schema";

import { hashOf } from "./curseEffects";
import { changeCurse } from "./curses";
import { curses, gameClock, gameNow } from "./ledger";
import {
    after,
    type Curse,
    isActive,
    type LongShot,
    overlap,
    type Place,
} from "./model";
import { MINUTE } from "./rules";

/** As on the card: the seekers are so close when it is played. */
export const SHOT_KM = { small: 3, medium: 8, large: 80 };
export const GUESS_MINUTES = 5;
/** As on the card; the hiders can change it. */
export const FREEZE_MINUTES = { small: 18, medium: 27, large: 45 };

const pauses = () => gameClock.get()?.pauses ?? [];

/** Until when they can guess; Infinity in a pause without an end. */
export const guessUntil = (curse: Curse) =>
    after(curse.at, curse.shot!.guessMinutes * MINUTE, pauses());

export type ShotState = "guessing" | "checking" | "frozen" | "right" | "over";

export const shotState = (curse: Curse, now = gameNow()): ShotState => {
    const { guess, verdict } = curse.shot!;
    if (verdict === "right") return "right";
    if (!isActive(curse, now, pauses())) return "over";
    if (verdict === "wrong") return "frozen";
    if (guess) return "checking";
    return now < guessUntil(curse) ? "guessing" : "frozen";
};

/** For seekers: there is one guess, and only in time. */
export const sendGuess = (id: string, station: Place & { id: string }) => {
    const curse = curses.get().find((c) => c.id === id);
    if (!curse?.shot || shotState(curse) !== "guessing") return false;
    const { id: stationId, name, lat, lng } = station;
    const at = Math.round(gameNow());
    changeCurse(id, {
        shot: { ...curse.shot, guess: { id: stationId, name, lat, lng, at } },
    });
    return true;
};

/** Says how the guess was. A wrong one freezes from when it was made. */
export const giveVerdict = (
    id: string,
    verdict: NonNullable<LongShot["verdict"]>,
) => {
    const curse = curses.get().find((c) => c.id === id);
    if (!curse?.shot?.guess || curse.shot.verdict) return;
    const { guess, freezeMinutes } = curse.shot;
    const ran = guess.at - curse.at - overlap(pauses(), curse.at, guess.at);
    changeCurse(id, {
        shot: { ...curse.shot, verdict },
        ...(verdict === "right"
            ? { liftedAt: Math.round(gameNow()) }
            : { until: Math.round(curse.at + ran + freezeMinutes * MINUTE) }),
    });
};

/** As names of stops differ a little between lists. */
const SAME_M = 300;

/**
 * Whether the guessed station is the hiders' one. They may have chosen one
 * platform of it, so the whole station counts.
 */
export const isRightGuess = (
    guess: Place & { id: string },
    station: NonNullable<HiderState["station"]>,
    stations: StationPlace[],
) => {
    if (guess.id === station.id) return true;
    const whole = stations.find(
        (s) =>
            s.properties.id === guess.id ||
            s.stops?.some((stop) => stop.properties.id === guess.id),
    );
    if (whole) {
        if (whole.properties.id === station.id) return true;
        if (whole.stops?.some((stop) => stop.properties.id === station.id)) {
            return true;
        }
    }
    const plain = (name: string) => name.trim().toLowerCase();
    const name = whole ? (extractStationName(whole) ?? "") : guess.name;
    return (
        !!name &&
        plain(name) === plain(station.name) &&
        turf.distance([guess.lng, guess.lat], [station.lng, station.lat], {
            units: "meters",
        }) <= SAME_M
    );
};

const judging = new Set<string>();

/** For a hider's phone: judges a guess by itself, if it knows its station. */
export const judgeGuesses = async (load: () => Promise<StationPlace[]>) => {
    const { enabled, station } = hider.get();
    if (!enabled || !station) return;
    for (const { id, shot, liftedAt } of curses.get()) {
        if (!shot?.guess || shot.verdict || liftedAt || judging.has(id)) {
            continue;
        }
        judging.add(id);
        try {
            // Without a list only what is surely the same counts
            const stations = await load().catch(() => null);
            const right = isRightGuess(shot.guess, station, stations ?? []);
            if (right || stations?.length)
                giveVerdict(id, right ? "right" : "wrong");
        } finally {
            judging.delete(id);
        }
    }
};

/** The same on every phone, so that the circle is there once. */
export const circleKey = (id: string) => 1 + hashOf(`circle-${id}`) / 2 ** 32;

/** For seekers: the circle, on the map like the answer to a radar. */
export const drawCircle = (curse: Curse) => {
    if (!curse.shot) return;
    const key = circleKey(curse.id);
    if (questions.get().some((q) => q.key === key)) return;
    const { lat, lng, km } = curse.shot;
    questions.set([
        ...questions.get(),
        questionSchema.parse({
            id: "radius",
            key,
            data: {
                lat,
                lng,
                radius: km,
                unit: "kilometers",
                within: true,
                answered: true,
                submittedAt: curse.at,
                curse: curse.id,
                drag: false,
                collapsed: true,
            },
        }),
    ]);
};
