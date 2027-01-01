/**
 * The clock stopped by itself for a late answer, and somebody lets it run on.
 * Either side may; it favors the hiders, so it goes into the round notes.
 */
import { room } from "@/lib/share/roomSession";

import { dropFlag, raiseFlag } from "./flags";
import {
    asks,
    gameClock,
    gameNow,
    houseRules,
    replies,
    writeRecords,
} from "./ledger";
import { type Resumed, stoppingAsks, undoMs } from "./model";

const soon = { soon: true };

export const stoppingNow = (now = gameNow()) =>
    stoppingAsks(
        gameClock.get(),
        asks.get(),
        replies.get(),
        now,
        houseRules.get(),
    );

/** From now on the clock runs, whatever becomes of these questions. */
export const resumeLate = () => {
    const late = stoppingNow();
    if (!late.length || houseRules.get().lateResume === false) return false;
    const { clientId, name = "" } = room.get() ?? {};
    const at = Math.round(gameNow());
    writeRecords(
        Object.fromEntries(
            late.map((ask) => [
                `q:resume-${ask.key}`,
                {
                    key: ask.key,
                    asked: ask.at,
                    at,
                    by: name,
                    ...(clientId && { client: clientId }),
                } satisfies Resumed,
            ]),
        ),
        soon,
    );
    for (const { key } of late) {
        raiseFlag(`resume-${key}`, {
            title: "Hiding clock resumed",
            detail: "answer still missing",
            key,
            all: true,
        });
    }
    return true;
};

/** What this phone resumed and can still take back. */
export const undoableResumes = (now = gameNow()) => {
    const clock = gameClock.get();
    if (!clock || clock.foundAt !== null) return [];
    return (clock.resumed ?? []).filter(
        (r) =>
            r.client === room.get()?.clientId &&
            now - r.at < undoMs(houseRules.get()) &&
            asks.get().some((a) => a.key === r.key && a.at === r.asked) &&
            !replies.get().some((x) => x.key === r.key),
    );
};

/** The clock stands still again, as if nobody had tapped. */
export const undoResume = () => {
    const mine = undoableResumes();
    if (!mine.length) return false;
    writeRecords(
        Object.fromEntries(mine.map((r) => [`q:resume-${r.key}`, null])),
        soon,
    );
    for (const { key } of mine) dropFlag(`resume-${key}`);
    return true;
};
