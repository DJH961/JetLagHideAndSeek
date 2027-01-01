/** Things that just happened in the room and deserve a notice. */
import { atom } from "nanostores";

export type GameEvent =
    /** For hiders: a question arrived. */
    | { type: "submitted"; key: number }
    /** For seekers: a hider replied, with an answer or otherwise. */
    | { type: "answered"; key: number }
    /** For seekers: the waiting question was asked by itself. */
    | { type: "queued"; key: number }
    /** For hiders: a thermometer began. */
    | { type: "travel"; key: number }
    /** For seekers: a curse arrived, unblocked or ended. For hiders: done. */
    | {
          type: "curse";
          id: string;
          what: "played" | "done" | "lifted" | "freed";
      }
    /** For hiders: one minute is left to answer. */
    | { type: "minute"; key: number };

/**
 * Set for things this phone did not do itself, by `roomSession.ts`, `ledger.ts`
 * and `GameNotices.tsx`; the same one can come twice.
 */
export const gameEvent = atom<GameEvent | null>(null);

/** Set when another player started a new round, until this one has seen it. */
export const roundNews = atom<{ by: string } | null>(null);

/** Goes up with every new round, whoever started it. */
export const roundCount = atom(0);
