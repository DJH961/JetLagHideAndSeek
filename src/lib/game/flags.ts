/**
 * What the other side is told when somebody goes against the app or against
 * the usual order, record `q:flag-<id>`. Nothing is refused by it, and no text
 * says more than that it happened: never where the hiders are, that it is
 * their endgame, or what the right answer would have been.
 */
import { computed } from "nanostores";

import { questions } from "@/lib/context";
import { hider } from "@/lib/hider";
import { shareLocation, stageOf } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";

import { mySide, type Side } from "./clock";
import { type Draw, draws } from "./draw";
import {
    curses,
    dueHooks,
    gameClock,
    gameNow,
    records,
    requests,
    writeRecords,
} from "./ledger";
import type { DrawMark } from "./model";
import { subjectOf } from "./rules";

export interface Flag {
    id: string;
    /** Who did it; the other side is told. */
    side: Side;
    by: string;
    /** Server milliseconds. Later than now for an answer still held back. */
    at: number;
    title: string;
    detail?: string;
    /** The question it is about; its number is known on every phone. */
    key?: number;
    /** Counts for everybody, so their own side is told as well. */
    all?: boolean;
}

const PREFIX = "q:flag-";

/** Outside of a running round nothing is against its rules. */
export const takesFlags = computed(
    [room, gameClock],
    (session, clock) => !!session && !!clock && clock.foundAt === null,
);

/** One of the same id takes the place of the last, so that it counts once. */
export const raiseFlag = (
    id: string,
    flag: Pick<Flag, "title" | "detail" | "key" | "all"> &
        Partial<Pick<Flag, "at" | "side" | "by">>,
    /** Also after the round, as for a changed result. */
    { always = false }: { always?: boolean } = {},
) => {
    if (!room.get() || !(always || takesFlags.get())) return;
    writeRecords(
        {
            [PREFIX + id]: {
                id,
                side: mySide(),
                by: room.get()!.name,
                at: Math.round(gameNow()),
                ...flag,
            } satisfies Flag,
        },
        { soon: true },
    );
};

export const dropFlag = (id: string) => {
    if (records.get()[PREFIX + id]) {
        writeRecords({ [PREFIX + id]: null }, { soon: true });
    }
};

export const flagExists = (id: string) => !!records.get()[PREFIX + id];

/** All of the round, the newest first; also curses sent despite a warning. */
export const flags = computed([records, curses], (all, played): Flag[] =>
    [
        ...Object.keys(all)
            .filter((key) => key.startsWith(PREFIX))
            .map((key) => all[key] as Flag),
        ...played
            .filter((c) => c.despite)
            .map(
                (c): Flag => ({
                    id: `curse-${c.id}`,
                    side: "hiders",
                    by: "",
                    at: c.at,
                    title: `Curse sent despite a warning: ${c.name}`,
                }),
            ),
    ].sort((a, b) => b.at - a.at),
);

/* The question drawn after a Randomize */

/** A deleted draft can be brought back for a few seconds. */
const GONE_MS = 10_000;
const goneSince = new Map<number, number>();

const redrawnBy = (draw: Draw, now: number): string | null => {
    const mark = records.get()[`q:drawdone-${draw.from}`] as
        | DrawMark
        | undefined;
    const drawn = draw.options[draw.index];
    if (mark?.key !== draw.key || drawn.type === "photo") return null;
    const made = questions.get().find((q) => q.key === draw.key);
    if (made) {
        goneSince.delete(draw.key);
        return stageOf(made) !== "draft" && subjectOf(made) !== drawn.subject
            ? "Another question was asked"
            : null;
    }
    // One this phone cannot read is not gone, and the hiders may have agreed
    const known = !!room.get()?.state.records[`q:${draw.key}`]?.value;
    const agreed = requests
        .get()
        .some(
            (r) =>
                r.type === "delete" &&
                r.key === draw.key &&
                r.state === "agreed",
        );
    if (known || agreed) return null;
    const since = goneSince.get(draw.key) ?? now;
    goneSince.set(draw.key, since);
    return now - since >= GONE_MS ? "It was deleted" : null;
};

/** For seekers: whether what was drawn at random was asked like that. */
export const watchDraws = (now = gameNow()) => {
    for (const draw of draws.get().values()) {
        const id = `redraw-${draw.from}`;
        const why = redrawnBy(draw, now);
        if (why && !flagExists(id)) {
            raiseFlag(id, {
                title: "Drawn question not asked",
                detail: `${why}. Drawn: ${draw.options[draw.index].label}`,
                side: "seekers",
            });
        } else if (!why && !goneSince.has(draw.key)) {
            dropFlag(id);
        } else if (!why) {
            // Nothing else may happen until then
            setTimeout(() => watchDraws(), GONE_MS + 500);
        }
    }
};
dueHooks.push(watchDraws);

/** A seeker who hides where they are takes the endgame warning away. */
shareLocation.listen((on, before) => {
    const session = room.get();
    if (!session || hider.get().enabled || on === before) return;
    const id = `location-${session.clientId}`;
    if (on) dropFlag(id);
    else {
        raiseFlag(id, {
            title: `${session.name || "A seeker"} stopped sharing their location`,
            detail: "No endgame warning for them",
        });
    }
});
