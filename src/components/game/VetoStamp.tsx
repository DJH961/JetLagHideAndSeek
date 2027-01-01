/** The marks of a veto and of a randomize, on the card of the question. */
import { Ban, Shuffle } from "lucide-react";
import { useEffect, useState } from "react";

import { stateOf, useAsked } from "@/lib/game/catalog";

export type Played = "veto" | "randomize";

const MARKS = {
    veto: { Icon: Ban, stamp: "Veto", word: "Vetoed" },
    randomize: { Icon: Shuffle, stamp: "Randomized", word: "Randomized" },
};

export const isPlayed = (outcome: string | null): outcome is Played =>
    outcome === "veto" || outcome === "randomize";

/** Icon and word, for collapsed cards. */
export const PlayedWord = ({ outcome }: { outcome: Played }) => {
    const { Icon, word } = MARKS[outcome];
    return (
        <span className="inline-flex items-center gap-1 align-middle font-semibold">
            <Icon aria-hidden className="size-3.5 shrink-0" />
            {word}
        </span>
    );
};

/** Stamps which have come in already; opening a card again keeps them still. */
const stamped = new Set<number>();

/** A stamp, and in one line what it means. */
export const PlayedStamp = ({
    askKey,
    outcome,
    subject,
}: {
    askKey: number;
    outcome: Played;
    subject: string;
}) => {
    const game = useAsked();
    const [fresh] = useState(() => !stamped.has(askKey));
    useEffect(() => {
        stamped.add(askKey);
    }, [askKey]);
    const { Icon, stamp } = MARKS[outcome];
    const { cost } = stateOf(subject, game);
    const meaning =
        outcome === "randomize"
            ? "Another question takes its place."
            : game.rules.xOnce
              ? game.rules.veto === "block"
                  ? "Blocked until the others of its category were asked."
                  : "It does not count as asked, so it may come again."
              : game.rules.veto === "block"
                ? "Blocked for the rest of the round."
                : `May be asked again, at ${cost === 2 ? "twice" : `${cost} times`} the cost.`;
    // Only a veto is final enough for a stamp
    if (outcome === "randomize") {
        return (
            <p className="flex items-center gap-2 text-[13px] leading-tight">
                <Icon aria-hidden className="size-5 shrink-0" />
                <span className="min-w-0">
                    <b className="block text-[15px]">{stamp}</b>
                    {meaning}
                </span>
            </p>
        );
    }
    return (
        <div className="flex items-center gap-3">
            <p
                className={`ml-1 flex shrink-0 -rotate-6 items-center gap-1 rounded-md border-[3px] border-double border-foreground px-2 py-0.5 text-[15px] font-bold uppercase tracking-wider ${fresh ? "motion-safe:animate-in motion-safe:zoom-in-150 motion-safe:duration-300" : ""}`}
            >
                <Icon aria-hidden className="size-4 shrink-0" />
                {stamp}
            </p>
            <p className="min-w-0 text-[13px] leading-tight">{meaning}</p>
        </div>
    );
};
