import { persistentAtom } from "@nanostores/persistent";

/**
 * Everything about the hider lives here and only on this phone. It must never
 * become part of a link, a file, a room or `hidingZone` in context.ts.
 */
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
    spot: { lat: number; lng: number; updatedAt: number } | null;
    /** Auto: a question is endgame when the seekers asked inside the zone. */
    endgame: "auto" | "on" | "off";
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
    basisOverrides: {},
    sent: {},
};

export const hider = persistentAtom<HiderState>("hider", INITIAL_HIDER, {
    encode: JSON.stringify,
    decode: (x) => ({ ...INITIAL_HIDER, ...JSON.parse(x) }),
});
