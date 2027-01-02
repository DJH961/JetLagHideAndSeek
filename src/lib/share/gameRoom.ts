/**
 * The game inside a live room: who plays what, and how far each question is.
 * Pure types, stores and rules; `roomSession.ts` fills the stores.
 *
 * Everyone joins the same room. Your role is the Seeker/Hider switch
 * (`hider.enabled`). There can be several of both.
 *
 * Who sees what:
 *  - Seekers see every question at every stage, and each other's location.
 *  - Hiders see submitted and answered questions, and the seekers' location.
 *  - A hider's station, spot and answers in progress never leave the phone.
 *    Nobody else is told where a hider is; only that they are a hider.
 */
import { persistentAtom } from "@nanostores/persistent";
import { atom } from "nanostores";

import type { Question } from "@/maps/schema";

export type Role = "seeker" | "hider";

/**
 * What this version understands, told with every presence. Raise it by one when
 * a room holds something which older versions drop, and add it to `levelNeeded`
 * in `appLevel.ts`.
 * Versions from before the number count as 0.
 *
 * 1: weather, and the matching questions of the expert pack
 * 2: the regional game with its questions, and switches for tentacles, custom
 *    questions, levels of divisions, radar and thermometer
 * 3: no time limit for questions
 */
export const APP_LEVEL = 3;

/** What a phone tells the room about itself, encrypted, with every sync. */
export interface Presence {
    name: string;
    role: Role;
    /** Seekers only, and only while they share it. */
    location?: PlayerLocation;
    /** See `APP_LEVEL`; absent while it could not be read. */
    app?: number;
    /** Plays without GPS: the location is one chosen on the map. */
    noGps?: boolean;
}

export interface PlayerLocation {
    lat: number;
    lng: number;
    /** Metres. */
    accuracy: number;
    /** When it was measured, in server milliseconds. */
    at: number;
}

export interface Player extends Presence {
    clientId: string;
    /** Server milliseconds. */
    seenAt: number;
    isMe: boolean;
}

/** Everyone in the room, me included; empty outside of a room. */
export const players = atom<Player[]>([]);

/** This phone's own choice. Has no effect for hiders, who never share. */
export const shareLocation = persistentAtom<boolean>("shareLocation", true, {
    encode: JSON.stringify,
    decode: JSON.parse,
});

export type LocationState =
    | { state: "off" }
    | { state: "waiting" }
    | { state: "sharing"; at: number }
    | { state: "blocked" }
    | { state: "failed" };

/** Whether this phone's location reaches the room at the moment. */
export const locationState = atom<LocationState>({ state: "off" });

/** draft: only seekers see it. submitted: waiting for the hiders. */
export type Stage = "draft" | "submitted" | "answered";

export const stageOf = (question: Question): Stage => {
    const { answered, submittedAt } = question.data as {
        answered?: boolean;
        submittedAt?: number;
    };
    // Questions from before unanswered ones existed have no `answered`
    if (answered !== false) return "answered";
    return submittedAt === undefined ? "draft" : "submitted";
};

export const visibleTo = (role: Role, question: Question) =>
    role === "seeker" || stageOf(question) !== "draft";

/** A location older than this says nothing about where a seeker is now. */
export const LOCATION_FRESH_MS = 5 * 60_000;
