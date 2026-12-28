/**
 * Two seekers asked at the same moment, before either heard of the other. Only
 * one question is open at a time, so all phones must agree on which. Pure: the
 * same records give the same answer everywhere, on a hider's phone too.
 */
import type { GameClock, Reply, Undone } from "./model";

/** As in `ledger.ts`: a reply from before a question was asked again. */
const SLACK_MS = 3000;

interface Open {
    key: number;
    at: number;
    /** 0 goes first. */
    rank: number;
}

const NONE: ReadonlyMap<number, number> = new Map();

/**
 * The open questions which must wait, earliest first, each with the key of the
 * one that stays. That is one which has an answer already, else one drawn after
 * a randomize, else the one asked first.
 */
export const crowdedOut = (
    /** All records of the room by key, questions included. */
    values: Record<string, unknown>,
    now: number,
): ReadonlyMap<number, number> => {
    const clock = values["q:game"] as GameClock | null | undefined;
    if (clock && clock.foundAt !== null) return NONE;

    const replyTo = (key: number, at = -Infinity) =>
        [values[`q:reply-${key}`], values[`q:entered-${key}`]].find((value) => {
            const reply = value as Reply | null | undefined;
            const undo = values[`q:undo-${key}`] as Undone | null | undefined;
            return (
                reply && reply.at !== undo?.reply && reply.at > at - SLACK_MS
            );
        }) as Reply | undefined;

    const open: Open[] = [];
    const look = (key: number, at: number) => {
        if (clock && at < clock.hidingFrom) return;
        const reply = replyTo(key, at);
        if (reply && reply.revealAt <= now) return;
        open.push({ key, at, rank: reply ? 0 : 2 });
    };
    for (const [name, value] of Object.entries(values)) {
        if (!value) continue;
        const ask = /^q:(ask-)?(-?\d.*)$/.exec(name);
        if (!ask) continue;
        if (ask[1]) {
            look(Number(ask[2]), (value as { at: number }).at);
            continue;
        }
        const data = (value as { data?: Record<string, unknown> }).data;
        if (data?.answered === false && typeof data.submittedAt === "number") {
            look(Number(ask[2]), data.submittedAt);
        }
    }
    if (open.length < 2) return NONE;

    for (const [name, value] of Object.entries(values)) {
        if (!value || !name.startsWith("q:draw-")) continue;
        const draw = value as { from: number; reply: number; key: number };
        const drawn = open.find((o) => o.key === draw.key);
        if (!drawn || drawn.rank === 0) continue;
        const reply = replyTo(draw.from);
        const counts =
            reply?.outcome === "randomize" && reply.at === draw.reply;
        // Without its randomize it goes altogether, see `draw.ts`
        if (counts) drawn.rank = 1;
        else open.splice(open.indexOf(drawn), 1);
    }
    open.sort((a, b) => a.rank - b.rank || a.at - b.at || a.key - b.key);
    const [first, ...others] = open;
    return new Map(
        others.filter((o) => o.rank !== 0).map((o) => [o.key, first.key]),
    );
};
