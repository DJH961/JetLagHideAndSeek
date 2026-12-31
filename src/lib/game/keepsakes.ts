/**
 * What the seekers had to keep for the hiders, such as an egg: at the catch
 * both sides are asked whether it is still there. If not, the hiders get the
 * minutes of the card. The first answer counts, until somebody corrects it.
 */
import { room } from "@/lib/share/roomSession";

import { curseCard } from "./curses";
import { specOf } from "./curseSpecs";
import { curses, gameNow, keeps, writeRecords } from "./ledger";
import type { Curse, GameClock, Kept } from "./model";

/** They had it, and nobody said since that it is lost. */
const wasKept = (curse: Curse) =>
    !!curseCard(curse.card)?.carry &&
    !!curse.failMinutes &&
    curse.liftedAt === undefined &&
    // Still to be fetched: then there is nothing to lose
    (curse.freedAt !== undefined || !!curse.doneAt || !curse.blocks);

/** Answers of this catch; one taken back is asked about again. */
const answersOf = (clock: GameClock) =>
    keeps.get().filter((k) => clock.foundAt !== null && k.at >= clock.foundAt);

export interface Keepsake {
    curse: Curse;
    /** "the egg, whole" */
    what: string;
    answer: Kept | undefined;
}

export const keepsakesOf = (clock: GameClock | null): Keepsake[] => {
    if (!clock || clock.foundAt === null) return [];
    const answers = answersOf(clock);
    return curses
        .get()
        .filter((c) => c.at >= clock.hidingFrom && wasKept(c))
        .map((curse) => ({
            curse,
            what: specOf(curse.card).keep ?? "what you had to keep",
            answer: answers.find((k) => k.id === curse.id),
        }));
};

export const answerKept = (curse: Curse, kept: boolean) =>
    writeRecords(
        {
            [`q:kept-${curse.id}`]: {
                id: curse.id,
                kept,
                minutes: curse.failMinutes!,
                reason: `Curse of the ${curse.name}, lost`,
                at: Math.round(gameNow()),
                by: room.get()?.name ?? "",
            } satisfies Kept,
        },
        { soon: true },
    );

/** What the hiders gain by things which were lost. */
export const lostGains = (clock: GameClock) =>
    keepsakesOf(clock).flatMap(({ answer }) =>
        answer && !answer.kept
            ? [{ reason: answer.reason, minutes: answer.minutes }]
            : [],
    );

/** Nothing is saved while one is open. */
export const isKeptOpen = (clock: GameClock | null) =>
    keepsakesOf(clock).some((k) => !k.answer);
