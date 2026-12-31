/** Which questions of the book are still open, type by type. */
import { useStore } from "@nanostores/react";
import { useState } from "react";

import { ConfirmAgain } from "@/components/cards/CategoryGrid";
import { BUTTON, useEdition } from "@/components/cards/shared";
import { Camera } from "@/components/icons";
import { TypeIcon } from "@/components/TypeIcon";
import {
    catalog,
    type Entry,
    entryProblem,
    listQuestions,
    openFirst,
    type QuestionState,
    stateText,
    useAsked,
    withAsked,
} from "@/lib/game/catalog";
import { houseRules, sizeNow } from "@/lib/game/ledger";
import { type AskType, freeDistance } from "@/lib/game/rules";
import { QUESTION_LABELS } from "@/lib/questionStyle";
import { cn } from "@/lib/utils";

const LABELS: Record<AskType, string> = { ...QUESTION_LABELS, photo: "Photo" };

export const OpenQuestions = ({
    at,
    onStart,
    onOwn,
}: {
    /** Where the seekers are, which decides the admin divisions. */
    at?: { lat: number; lng: number };
    onStart: (entry: Entry) => void;
    /** To type a distance of one's own. */
    onOwn: (type: "radius" | "thermometer") => void;
}) => {
    const game = useAsked();
    const chosen = useEdition();
    const rules = useStore(houseRules);
    const all = listQuestions(
        withAsked(
            catalog(chosen, useStore(sizeNow), at, rules.photos, rules),
            game.asks,
        ),
        game,
    ).map((x) => ({ ...x, problem: entryProblem(x, chosen) }));
    const [again, setAgain] = useState<{
        entry: Entry;
        state: QuestionState;
    } | null>(null);
    const types = [...new Set(all.map((x) => x.type))];

    return (
        <div className="flex flex-col gap-3">
            {types.map((type) => {
                const listed = all.filter((x) => x.type === type);
                // Distances stay by length, the others have the open ones first
                const measured = type === "radius" || type === "thermometer";
                const own = measured
                    ? listed
                    : openFirst(listed, (x) => x.state);
                const open = own.filter(
                    (x) => x.state.status === "open" && !x.problem,
                );
                return (
                    <section key={type} aria-label={LABELS[type]}>
                        <h3 className="mb-1 flex items-center gap-2 text-[15px] font-semibold tabular-nums">
                            {type === "photo" ? (
                                <Camera aria-hidden className="size-5" />
                            ) : (
                                <TypeIcon type={type} className="size-5" />
                            )}
                            {LABELS[type]} {open.length} of {own.length} open
                        </h3>
                        <div className="grid grid-cols-2 gap-1">
                            {own.map((entry) => {
                                const note =
                                    stateText(entry.state) || entry.problem;
                                return (
                                    <button
                                        key={entry.subject}
                                        type="button"
                                        disabled={
                                            entry.state.blocked ||
                                            !!entry.problem
                                        }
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
                            {measured && freeDistance(type, rules) && (
                                <button
                                    type="button"
                                    className={BUTTON}
                                    onClick={() => onOwn(type)}
                                >
                                    Own distance
                                </button>
                            )}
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
