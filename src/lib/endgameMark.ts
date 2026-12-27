/**
 * Whether a question counts for the endgame, as known on this phone alone.
 * Nothing of it is shared: seekers only ever see their own guess.
 */
import type { Ask } from "@/lib/game/model";
import type { HiderState } from "@/lib/hider";
import {
    hiderBasisOf,
    type SearchState,
    type SharedEndgame,
    type StationSearch,
} from "@/lib/searchStation";
import { inEndgameAt } from "@/maps/hiderAnswer";
import type { Question, Units } from "@/maps/schema";

export type EndgameMark = "Endgame" | "Endgame?" | null;

/** For a seeker: taken from the spot, by the search open on this phone. */
const guessed = (
    key: number,
    search: StationSearch | null,
    found: SearchState | null,
): EndgameMark =>
    search &&
    !search.hider &&
    found?.state === "ready" &&
    found.rows.some((row) => row.key === key && row.basis === "spot")
        ? "Endgame?"
        : null;

export const markOfQuestion = (
    question: Question,
    state: HiderState,
    radius: number,
    unit: Units,
    search: StationSearch | null,
    found: SearchState | null,
): EndgameMark => {
    if (!state.enabled) return guessed(question.key, search, found);
    return hiderBasisOf(question, state, radius, unit) === "spot"
        ? "Endgame"
        : null;
};

/**
 * The same guess for a photo, which has no place: asked since the seekers
 * started the endgame here, or after a question taken from the spot.
 */
export const guessedPhoto = (
    at: number,
    search: StationSearch | null,
    found: SearchState | null,
    shared: Pick<SharedEndgame, "id" | "at"> | null,
    asked: Pick<Ask, "key" | "at">[],
): EndgameMark => {
    if (!search || search.hider) return null;
    if (shared?.id === search.stationId && at >= shared.at) return "Endgame?";
    if (found?.state !== "ready") return null;
    const before = found.rows
        .filter((row) => !row.fixed)
        .map((row) => ({
            basis: row.basis,
            at: asked.find((a) => a.key === row.key)?.at ?? Infinity,
        }))
        .filter((row) => row.at <= at)
        .sort((a, b) => a.at - b.at);
    return before.at(-1)?.basis === "spot" ? "Endgame?" : null;
};

/** A photo has no place it is worked out from, only the time it was asked. */
export const markOfPhoto = (at: number, state: HiderState): EndgameMark => {
    if (!state.enabled || state.endgame === "off") return null;
    return state.endgame === "on" || inEndgameAt(state, at) ? "Endgame" : null;
};
