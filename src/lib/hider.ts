import { persistentAtom } from "@nanostores/persistent";
import { computed } from "nanostores";

/**
 * Everything about the hider lives here and only on this phone. It must never
 * become part of a link, a file, a room or `hidingZone` in context.ts.
 */
/** Server milliseconds; `to` is null while it runs. */
export interface EndgameSpan {
    from: number;
    to: number | null;
    /** By the seekers coming in, or by hand, which only a hand stops. */
    by: "auto" | "hand";
}

export const runningEndgame = ({ endgameSpans }: HiderState) =>
    endgameSpans?.find((span) => span.to === null) ?? null;

export interface HiderState {
    enabled: boolean;
    station: {
        id: string;
        name: string;
        /** Which of the station's locations, such as "Tram stop". */
        detail?: string;
        lat: number;
        lng: number;
    } | null;
    /** Where the hider physically is. */
    spot: {
        lat: number;
        lng: number;
        updatedAt: number;
        /** Metres, if GPS gave it. */
        accuracy?: number;
    } | null;
    /** "auto" goes by `endgameSpans`; "on" and "off" hold for every question. */
    endgame: "auto" | "on" | "off";
    /** When my endgame ran, oldest first: it can stop and start again. */
    endgameSpans?: EndgameSpan[];
    /** Stopped by hand: nothing starts until the seekers left and came back. */
    endgameStopped?: boolean;
    /** Seekers counted as in my zone, and when each was last seen there. */
    endgameInside?: Record<string, number>;
    /** The last question looked at for whether it was asked in my zone. */
    endgameAsked?: string;
    /** Where I stay in this endgame, from when my spot was set or confirmed. */
    spotFixed?: { lat: number; lng: number };
    /** Agreed requests for another zone which this phone has used up,
     *  for another zone or another spot. */
    usedZoneRequests?: string[];
    /** Set by hand, so that GPS does not move the spot. */
    hold?: "hand";
    /** The hider locked the spot, until they unlock it. */
    locked?: boolean;
    /** The endgame, by its start, whose spot the hider has looked at. */
    endgameSeen?: number;
    /** "My GPS is wrong": it neither moves nor warns, until the hider trusts
     *  it again or it has agreed for a while. Older versions stored a place. */
    gpsWrong?: true | object;
    /** The warnings which came up already, by what they are about: each one
     *  makes a sound and shows a pop-up once. */
    warned?: Partial<Record<string, string>>;
    /** What GPS said when the round notes last told of a spot set by hand
     *  somewhere else. Only this phone knows where that was. */
    handNoted?: { lat: number; lng: number };
    /** Told that seekers come near; again after they were far away. */
    nearAnswered?: boolean;
    /** The end of a hiding time for which choosing was put off. */
    stationPutOff?: string;
    /** The end of a hiding time for which I am known to be in my zone. */
    zoneConfirmed?: string;
    /** When a notification last told of a start. */
    endgameToldAt?: number;
    /** When a question without a time of asking was first seen, by key. */
    seenAt?: Record<number, number>;
    /** The hider's choice for single questions, by question key. */
    basisOverrides: Record<number, HiderBasis>;
    /** Answers already sent. Later movement doesn't change them. */
    sent: Record<number, SentAnswer>;
}

export type HiderBasis = "station" | "spot";

export interface SentAnswer {
    /** Id as in `PossibleAnswer.id`. */
    answerId: string;
    label: string;
    basis: HiderBasis;
    at: number;
    /** Relevant question content; a changed question needs a new answer. */
    questionHash: string;
    /** What the question said before sending, for Undo. */
    previousAnswerId?: string | null;
}

export const INITIAL_HIDER: HiderState = {
    enabled: false,
    station: null,
    spot: null,
    endgame: "auto",
    endgameSpans: [],
    endgameStopped: false,
    endgameInside: {},
    seenAt: {},
    basisOverrides: {},
    sent: {},
};

export const hider = persistentAtom<HiderState>("hider", INITIAL_HIDER, {
    encode: JSON.stringify,
    // Older versions offered "Always" and "Never"
    decode: (x) => ({ ...INITIAL_HIDER, ...JSON.parse(x), endgame: "auto" }),
});

/**
 * For screenshots: nothing on the screen may tell where the hider is. Kept
 * past a reload, which must not bring the place back unasked.
 */
export const locationHidden = persistentAtom<boolean>("locationHidden", false, {
    encode: JSON.stringify,
    decode: JSON.parse,
});

/** Whether to leave out all that gives the hider's place away. */
export const hidesLocation = computed(
    [locationHidden, hider],
    (hidden, { enabled }) => hidden && enabled,
);
