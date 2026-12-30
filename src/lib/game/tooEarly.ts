/** Why the seekers should not say yet that they are done with a curse. */
import type { GameSize } from "@/lib/edition";

import { forSize, specOf } from "./curseSpecs";
import { after, type Curse, type GameClock } from "./model";
import { stayMs, watchTime } from "./travelAgent";

const MINUTE = 60_000;

export interface Early {
    text: string;
    /** Only said after the tap; the others are shown all the time. */
    soft?: true;
}

/** The game itself tells when it is over, so there is nothing to prove. */
export const provesItself = ({ card }: Pick<Curse, "card">) =>
    !!specOf(card).tools?.some(
        (t) => t.type === "meld" || t.type === "hangman",
    );

export const tooEarly = (
    curse: Curse,
    size: GameSize,
    now: number,
    pauses: GameClock["pauses"] = [],
): Early | null => {
    const { ms } = watchTime(curse.tools, now);
    if (curse.place && ms < stayMs(size)) {
        return { text: `First stay there for ${stayMs(size) / MINUTE} min.` };
    }
    for (const tool of specOf(curse.card).tools ?? []) {
        if (tool.type === "meld") return { text: "First say the same word." };
        if (
            tool.type === "hangman" &&
            (!curse.tools?.mask || String(curse.tools.mask).includes("_"))
        ) {
            return { text: "First find the word." };
        }
        const missed = Number(curse.tools?.missedAt ?? 0);
        if (
            tool.type === "retry" &&
            missed &&
            after(missed, forSize(tool.minutes, size) * MINUTE, pauses) > now
        ) {
            return { text: "Wait first, then try again." };
        }
        if (
            tool.type === "watch" &&
            tool.minutes &&
            ms < forSize(tool.minutes, size) * MINUTE
        ) {
            return { text: "The time is not up.", soft: true };
        }
    }
    return null;
};
