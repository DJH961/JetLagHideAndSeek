/** At the catch: do the seekers still have what they had to keep? */
import { useStore } from "@nanostores/react";

import { actionClass, primaryClass } from "@/components/hider/styles";
import { Check } from "@/components/icons";
import { answerKept, keepsakesOf } from "@/lib/game/keepsakes";
import { curses, keeps } from "@/lib/game/ledger";
import type { GameClock } from "@/lib/game/model";
import { hider } from "@/lib/hider";

export const KeptCheck = ({
    clock,
    missed,
}: {
    clock: GameClock;
    /** Somebody wanted to save without an answer. */
    missed: boolean;
}) => {
    useStore(curses);
    useStore(keeps);
    const hiding = useStore(hider).enabled;
    return keepsakesOf(clock).map(({ curse, what, answer }) => (
        <section
            key={curse.id}
            aria-label={curse.name}
            className="flex flex-col gap-2 rounded-xl border-2 border-primary p-3"
        >
            <p className="break-words text-[15px] leading-tight">
                <b className="block text-[17px]">
                    {hiding ? "Do they" : "Do you"} still have {what}?
                </b>
                {curse.name}. No gives the hiders {curse.failMinutes} min.
            </p>
            <div
                role="group"
                className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1"
            >
                {[true, false].map((kept) => {
                    const chosen = answer?.kept === kept;
                    return (
                        <button
                            key={String(kept)}
                            type="button"
                            aria-pressed={chosen}
                            className={chosen ? primaryClass : actionClass}
                            onClick={() => answerKept(curse, kept)}
                        >
                            {chosen && <Check aria-hidden className="size-4" />}
                            {kept ? "Yes" : "No"}
                        </button>
                    );
                })}
            </div>
            {answer ? (
                <p className="text-[13px] text-muted-foreground">
                    {answer.by && `Said by ${answer.by}. `}Can be changed until
                    it is saved.
                </p>
            ) : (
                <p
                    role={missed ? "alert" : undefined}
                    className={
                        missed
                            ? "text-[15px] font-semibold"
                            : "text-[13px] text-muted-foreground"
                    }
                >
                    {missed
                        ? "Answer this first, then save."
                        : "The first answer counts for everybody."}
                </p>
            )}
        </section>
    ));
};
