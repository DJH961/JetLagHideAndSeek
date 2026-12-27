/** Things that just happened in the room and deserve a notice. */
import { atom } from "nanostores";

export type GameEvent =
    /** For hiders: a question arrived. */
    | { type: "submitted"; key: number }
    /** For seekers: a hider answered. */
    | { type: "answered"; key: number };

/** Set once per event by `roomSession.ts`, never for this phone's own acts. */
export const gameEvent = atom<GameEvent | null>(null);

/** Set when another player started a new round, until this one has seen it. */
export const roundNews = atom<{ by: string } | null>(null);

/** Goes up with every new round, whoever started it. */
export const roundCount = atom(0);
