/**
 * A curse as it reaches the seekers: a moment of its own, only to be read. What
 * became of it is asked later, on the screen behind the skull in the top row.
 */
import { type ReactNode, useRef } from "react";

import { IconTile } from "@/components/game/Line";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { Skull, TriangleAlert } from "@/components/icons";
import { Sheet } from "@/components/share/parts";
import { todoNow } from "@/lib/game/curseNow";
import type { Curse } from "@/lib/game/model";

import { AnswerFirst } from "./AnswerFirst";
import { Guess, ShotTimer } from "./LongShot";
import { OnMap } from "./MapInfo";
import { FinePrint } from "./parts";
import { PassengerStatus } from "./Passenger";
import { RulesIcon } from "./RulesIcon";

/** A tap on the map as it comes up must not close it unread. */
const UNREAD_MS = 800;

export const CurseArrival = ({
    curse,
    now,
    facts,
    handed,
    onOkay,
    onLater,
    onOpen,
}: {
    curse: Curse;
    now: number;
    /** What it does to the game, and what the hiders gave with it. */
    facts: ReactNode;
    handed: ReactNode;
    /** Read. */
    onOkay: () => void;
    /** Put away without a word: it stays marked as new. */
    onLater: () => void;
    /** To the screen to return to. */
    onOpen: () => void;
}) => {
    const cameAt = useRef(Date.now());
    const todo = todoNow(curse, now);
    const { place } = curse;
    // The clock runs already: no moment to read, the guess is right here
    if (todo === "guess") {
        return (
            <Sheet
                label={`New curse: ${curse.name}. Guess now`}
                onDismiss={() =>
                    Date.now() - cameAt.current > UNREAD_MS && onLater()
                }
            >
                <div className="relative -mx-4 flex !basis-[calc(100%+2rem)] flex-col items-center gap-2 border-b-2 border-curse-rim bg-curse px-4 pb-4 pt-3 text-curse-foreground first:-mt-4">
                    <span className="absolute right-2 top-2">
                        <RulesIcon section="curses" />
                    </span>
                    <h2 className="flex min-h-8 items-center gap-2 pr-10 font-show text-[15px] leading-tight">
                        <Skull aria-hidden className="jl-skull size-5" />
                        New curse: {curse.name}
                    </h2>
                    <ShotTimer curse={curse} />
                    <p className="text-center text-[15px]">
                        Which station do they hide at? Wrong or no guess: frozen
                        for {curse.shot!.freezeMinutes} min.
                    </p>
                </div>
                <AnswerFirst curse={curse} />
                <Guess curse={curse} />
                <OnMap curse={curse} hiding={false} />
                <button type="button" className={actionClass} onClick={onOkay}>
                    Guess later, at the skull on top
                </button>
            </Sheet>
        );
    }
    return (
        <Sheet
            label={`New curse: ${curse.name}`}
            onDismiss={() =>
                Date.now() - cameAt.current > UNREAD_MS && onLater()
            }
        >
            <AnswerFirst curse={curse} />
            <div className="relative -mx-4 flex !basis-[calc(100%+2rem)] flex-col items-center gap-1 border-b-2 border-curse-rim bg-curse px-5 pb-5 pt-6 text-center text-curse-foreground first:-mt-4">
                <span className="absolute right-2 top-3">
                    <RulesIcon section="curses" />
                </span>
                <Skull aria-hidden className="jl-skull size-16" />
                <p className="text-[13px] font-semibold tabular-nums">
                    New curse{curse.number && `, No. ${curse.number}`}
                </p>
                <h2 className="w-full break-words font-show text-[19px] leading-tight">
                    {curse.name}
                </h2>
                {curse.task && (
                    <p className="mt-2 break-words text-[17px] leading-snug">
                        {curse.task}
                    </p>
                )}
            </div>
            {facts}
            {curse.despite && (
                <p className="flex items-start gap-1.5 text-[15px] font-semibold">
                    <TriangleAlert
                        aria-hidden
                        className="mt-0.5 size-4 shrink-0"
                    />
                    The hiders sent this despite a warning.
                </p>
            )}
            <PassengerStatus curse={curse} />
            {place && (
                <p className="break-words text-[17px] font-semibold">
                    {place.name}
                </p>
            )}
            {handed}
            <OnMap curse={curse} hiding={false} />
            <FinePrint card={curse.card} />
            <div className="sticky bottom-0 -mx-4 -mb-4 flex !basis-[calc(100%+2rem)] flex-col gap-2 border-t border-border bg-card px-4 pb-4 pt-3">
                <p className="flex items-center justify-center gap-1.5 text-[13px] text-muted-foreground">
                    Find it again at the top, at the
                    <IconTile
                        Icon={Skull}
                        tone="curse"
                        className="size-6 rounded-md [&>svg]:size-4"
                    />
                    <span className="sr-only">skull</span>
                </p>
                <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                    {todo === "do" && (
                        <button
                            type="button"
                            className={actionClass}
                            onClick={onOpen}
                        >
                            Do it now
                        </button>
                    )}
                    <button
                        type="button"
                        className={primaryClass}
                        onClick={onOkay}
                    >
                        Okay
                    </button>
                </div>
            </div>
        </Sheet>
    );
};
