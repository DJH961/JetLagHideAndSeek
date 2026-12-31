/**
 * How a question or an answer is handed over: the phone which sends it adds
 * when it went out, and the first phone of the other side which gets it says
 * so. From the two every phone works out the same start of the time to answer
 * and of Undo. Pure, but for the list of what this phone is sending.
 *
 * `at` of the question or reply stays what it was, as everything goes by it.
 * Without `SentMark`, as from older versions, the time starts there.
 */
import { atom } from "nanostores";

/** What is on its way: a question, or how it was replied to. */
export type Sent = "ask" | "reply";

/**
 * Record `q:sent-ask-<key>` or `q:sent-reply-<key>`, sent together with what it
 * is about. Each new attempt to send it sets `at` again.
 */
export interface SentMark {
    key: number;
    /** `at` of the question or reply: asked again, it is another one. */
    of: number;
    at: number;
    /** 0: nobody of the other side is in the room, so nothing to wait for. */
    wait?: 0;
}

/** Record `q:got-...`: a phone of the other side has it since `at`. */
export type GotMark = Omit<SentMark, "wait">;

export const SENT = "q:sent-";
export const GOT = "q:got-";
export const sentName = (what: Sent, key: number) => `${SENT}${what}-${key}`;
export const gotName = (what: Sent, key: number) => `${GOT}${what}-${key}`;

/** The bar stays at least this long, and the time never starts before. */
export const BAR_MS = 1700;
/** The other side is waited for no longer than this once it went out. */
export const WAIT_MS = 3500;
/** Without a connection the bar ends then. */
export const UNSENT_MS = 4000;

/**
 * When the time starts for what was asked or replied at `of`. Infinity while
 * it has not left this phone.
 */
export const startOf = (
    of: number,
    sent: SentMark | undefined,
    got: GotMark | undefined,
    unsent = false,
) => {
    if (sent?.of !== of) return of;
    if (unsent) return Infinity;
    const heard = got?.of === of ? got.at : Infinity;
    return Math.max(
        of + BAR_MS,
        Math.min(sent.at + (sent.wait ?? WAIT_MS), heard),
    );
};

/** Two phones wrote the same mark: the first one counts. */
export const mergeMarks = (mine: unknown, theirs: unknown) => {
    const [a, b] = [mine, theirs] as (GotMark | null)[];
    if (!a || !b || a.of !== b.of) return undefined;
    return a.at < b.at ? a : b;
};

/** What this phone is sending now, by "ask-<key>" or "reply-<key>". */
export const sendings = atom<Record<string, Sending>>({});

export interface Sending {
    what: Sent;
    key: number;
    of: number;
    /** By the clock of this phone. */
    since: number;
}
