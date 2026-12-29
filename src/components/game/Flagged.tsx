/** What either side did against the app or the usual order, for both to see. */
import { useStore } from "@nanostores/react";
import { TriangleAlert } from "lucide-react";

import type { Fold } from "@/components/share/Folds";
import { Note, Rows } from "@/components/share/parts";
import { mySide } from "@/lib/game/clock";
import { flags } from "@/lib/game/flags";
import { gameNow } from "@/lib/game/ledger";
import { timeText } from "@/lib/game/rests";
import { hider } from "@/lib/hider";
import { numbers } from "@/lib/numbering";

export const useFlagged = (): Fold | null => {
    const all = useStore(flags).filter((f) => f.at <= gameNow());
    const side = mySide(useStore(hider).enabled);
    const numberOf = useStore(numbers);
    if (all.length === 0) return null;
    return {
        id: "flagged",
        label: `Flagged (${all.length})`,
        content: (
            <div className="flex flex-col gap-1">
                <Rows>
                    {all.map((f) => (
                        <li key={f.id} className="flex items-start gap-2 py-1">
                            <TriangleAlert
                                aria-hidden
                                className="mt-0.5 size-4 shrink-0"
                            />
                            <span className="min-w-0 flex-1 break-words text-[15px] leading-tight">
                                {f.title}
                                <span className="block text-[13px] text-muted-foreground">
                                    {[
                                        timeText(f.at),
                                        f.by ||
                                            (f.side === side
                                                ? "Your side"
                                                : `The ${f.side}`),
                                        f.key !== undefined &&
                                            numberOf.get(f.key) &&
                                            `Question ${numberOf.get(f.key)}`,
                                        f.detail,
                                    ]
                                        .filter(Boolean)
                                        .join(", ")}
                                </span>
                            </span>
                        </li>
                    ))}
                </Rows>
                <Note>Both sides see this. It changes nothing by itself.</Note>
            </div>
        ),
    };
};
