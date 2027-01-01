/**
 * The bar "Sending", and what is known of the way to the other side. Only shows
 * it: nothing waits for the bar, and it ends whatever the connection does.
 */
import { useStore } from "@nanostores/react";
import { computed } from "nanostores";

import { players } from "@/lib/share/gameRoom";
import {
    BAR_MS,
    type GotMark,
    gotName,
    type Sending,
    sendings,
    type Sent,
    type SentMark,
    sentName,
    startOf,
    UNSENT_MS,
} from "@/lib/share/handshake";
import { room } from "@/lib/share/roomSession";

import { askOf, asks, gameNow, records, replyOf, second } from "./ledger";

/** Whatever happens, such as a clock which is wrong. */
const LONGEST_MS = 8000;
const LOOK_MS = 100;

const atOf = (what: Sent, key: number) =>
    (what === "ask" ? askOf(key) : replyOf(key))?.at;

const markOf = (what: Sent, key: number) => ({
    sent: records.get()[sentName(what, key)] as SentMark | undefined,
    got: records.get()[gotName(what, key)] as GotMark | undefined,
});

const isDone = ({ what, key, of, since }: Sending, now = Date.now()) => {
    // Taken back meanwhile
    if (atOf(what, key) !== of) return true;
    const elapsed = now - since;
    if (elapsed < BAR_MS) return false;
    if (elapsed >= LONGEST_MS) return true;
    const { sent, got } = markOf(what, key);
    if (room.get()?.state.records[sentName(what, key)]?.pending) {
        return elapsed >= UNSENT_MS;
    }
    return gameNow() >= startOf(of, sent, got);
};

/** Takes off what is done; returns whether anything is left. */
export const endSendings = (now?: number) => {
    const all = Object.entries(sendings.get());
    const left = all.filter(([, x]) => !isDone(x, now));
    if (left.length < all.length) sendings.set(Object.fromEntries(left));
    return left.length > 0;
};

let timer: ReturnType<typeof setInterval> | undefined;

/** Starts once in the browser, with the ledger. */
export const watchSendings = () => {
    const stop = () => {
        clearInterval(timer);
        timer = undefined;
    };
    const unlisten = sendings.subscribe((all) => {
        if (!Object.keys(all).length) stop();
        else timer ??= setInterval(() => endSendings(), LOOK_MS);
    });
    return () => {
        unlisten();
        stop();
    };
};

/** Whether the bar is on for this question, or for the reply to it. */
export const useSending = (what: Sent, key: number) =>
    `${what}-${key}` in useStore(sendings);

/** Phones of the other side look at least this often while they are awake. */
const SEEN_MS = 15_000;

/** What the sender may be told; null when nothing is known. */
export const arrivalOf = (
    what: Sent,
    key: number,
): "received" | "waiting" | null => {
    const session = room.get();
    const of = atOf(what, key);
    const { sent, got } = markOf(what, key);
    if (!session || of === undefined || sent?.of !== of) return null;
    if (session.state.records[sentName(what, key)]?.pending) return null;
    if (got?.of === of) return "received";
    if (sent.wait === 0) return null;
    // Awake since then but silent: an older version, which does not say it
    const silent = players
        .get()
        .some(
            (p) =>
                !p.isMe &&
                p.role === (what === "ask" ? "hider" : "seeker") &&
                p.seenAt > sent.at + SEEN_MS,
        );
    return silent ? null : "waiting";
};

const changes = computed([records, room, players, asks, second], () => ({}));

export const useArrival = (what: Sent, key: number) => {
    useStore(changes);
    return arrivalOf(what, key);
};
