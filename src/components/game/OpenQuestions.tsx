/** Which questions of the book are still open, type by type. */
import { useStore } from "@nanostores/react";
import { useState } from "react";

import { ConfirmAgain } from "@/components/cards/CategoryGrid";
import { BUTTON, useEdition } from "@/components/cards/shared";
import {
    catalog,
    type Entry,
    listQuestions,
    openFirst,
    type QuestionState,
    stateText,
    useAsked,
} from "@/lib/game/catalog";
import { houseRules, sizeNow } from "@/lib/game/ledger";
import type { AskType } from "@/lib/game/rules";
import { QUESTION_LABELS } from "@/lib/questionStyle";
import { cn } from "@/lib/utils";

const LABELS: Record<AskType, string> = { ...QUESTION_LABELS, photo: "Photo" };

export const OpenQuestions = ({
    at,
    onStart,
}: {
    /** Where the seekers are, which decides the admin divisions. */
    at?: { lat: number; lng: number };
    onStart: (entry: Entry) => void;
}) => {
    const game = useAsked();
    const all = listQuestions(
        catalog(
            useEdition(),
            useStore(sizeNow),
            at,
            useStore(houseRules).photos,
        ),
        game,
    );
    const [again, setAgain] = useState<{
        entry: Entry;
        state: QuestionState;
    } | null>(null);
    const types = [...new Set(all.map((x) => x.type))];

    return (
        <div className="flex flex-col gap-3">
            {types.map((type) => {
                const own = openFirst(
                    all.filter((x) => x.type === type),
                    (x) => x.state,
                );
                const open = own.filter((x) => x.state.status === "open");
                return (
                    <section key={type} aria-label={LABELS[type]}>
                        <h3 className="mb-1 text-[15px] font-semibold tabular-nums">
                            {LABELS[type]} {open.length} of {own.length} open
                        </h3>
                        <div className="grid grid-cols-2 gap-1">
                            {own.map((entry) => {
                                const note = stateText(entry.state);
                                return (
                                    <button
                                        key={entry.subject}
                                        type="button"
                                        disabled={entry.state.blocked}
                                        className={cn(
                                            BUTTON,
                                            "min-w-0 flex-col py-1 text-center leading-tight",
                                            note &&
                                                "border-dashed bg-muted text-muted-foreground",
                                        )}
                                        onClick={() =>
                                            note
                                                ? setAgain({
                                                      entry,
                                                      state: entry.state,
                                                  })
                                                : onStart(entry)
                                        }
                                    >
                                        <span className="max-w-full break-words">
                                            {entry.name}
                                        </span>
                                        {note && (
                                            <span className="font-semibold">
                                                {note}
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    </section>
                );
            })}
            <ConfirmAgain
                state={again?.state ?? null}
                onClose={() => setAgain(null)}
                onConfirm={() => onStart(again!.entry)}
            />
        </div>
    );
};
