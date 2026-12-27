import { useStore } from "@nanostores/react";
import { Ban, Shuffle } from "lucide-react";
import { useState } from "react";

import { actionClass, primaryClass } from "@/components/hider/styles";
import { Sheet } from "@/components/share/parts";
import {
    asks,
    gameClock,
    houseRules,
    replies,
    reply,
} from "@/lib/game/ledger";
import type { HouseRules, Outcome } from "@/lib/game/model";
import { hider } from "@/lib/hider";
import { undoSent } from "@/lib/hiderController";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

type Action = Exclude<Outcome, "answered">;

const ACTIONS: Record<
    Action,
    { button: string; title: string; confirm: string; label: string }
> = {
    veto: {
        button: "Veto",
        title: "Play your Veto card?",
        confirm: "Veto this question",
        label: "Vetoed",
    },
    randomize: {
        button: "Randomize",
        title: "Play your Randomize card?",
        confirm: "Randomize this question",
        label: "Randomized",
    },
    cannot: {
        button: "I cannot answer",
        title: "Cannot answer?",
        confirm: "Send: cannot answer",
        label: "Cannot answer",
    },
};

const explain = (action: Action, veto: HouseRules["veto"]) => {
    if (action === "cannot") {
        return "Only if the subject is not in your zone, or a photo is impossible in the endgame. It counts as an answer, so you draw your cards.";
    }
    if (action === "randomize") {
        return "A random one of this kind replaces it. No cards.";
    }
    return veto === "block"
        ? "No answer, no cards. Out for the rest of the round."
        : "No answer, no cards. They may ask again at double cost.";
};

/** The card about to be played. */
const DrawnCard = ({ action }: { action: "veto" | "randomize" }) => {
    const Icon = action === "veto" ? Ban : Shuffle;
    return (
        <div
            aria-hidden
            className="mx-auto flex h-24 w-28 flex-col items-center justify-center gap-1 rounded-lg border-2 border-foreground bg-background shadow-md"
        >
            <Icon className="size-10" />
            <span className="text-[13px] font-bold uppercase">
                {ACTIONS[action].button}
            </span>
        </div>
    );
};

/** For hiders: Veto and Randomize for one open question. */
export const ReplyActions = ({ askKey }: { askKey: number }) => {
    const enabled = useStore(hider).enabled;
    const inRoom = !!useStore(room);
    const clock = useStore(gameClock);
    const rules = useStore(houseRules);
    const replied = useStore(replies).some((r) => r.key === askKey);
    const ask = useStore(asks).find((a) => a.key === askKey);
    const [wanted, setWanted] = useState<Action | null>(null);
    if (!enabled || !(inRoom || clock) || !ask || replied) return null;

    const offered: Action[] = [
        "veto",
        "randomize",
        ...(ask.type === "photo" ? ["cannot" as const] : []),
    ];
    const play = (action: Action) => {
        setWanted(null);
        // An answer still being worked out must not follow
        if (hider.get().sent[askKey]) undoSent(askKey);
        reply(askKey, action, { label: ACTIONS[action].label });
    };

    return (
        <div className="flex gap-2">
            {offered.map((action) => (
                <button
                    key={action}
                    type="button"
                    className={cn(
                        actionClass,
                        "min-h-10 min-w-0 flex-auto border-border px-2 py-1 text-[13px] font-medium leading-tight",
                    )}
                    onClick={() => setWanted(action)}
                >
                    {ACTIONS[action].button}
                </button>
            ))}
            {wanted && (
                <Sheet
                    label={ACTIONS[wanted].title}
                    onDismiss={() => setWanted(null)}
                >
                    <h2 className="text-[17px] font-semibold">
                        {ACTIONS[wanted].title}
                    </h2>
                    {wanted !== "cannot" && <DrawnCard action={wanted} />}
                    <p
                        className={cn(
                            "text-[15px]",
                            wanted !== "cannot" && "text-center",
                        )}
                    >
                        {explain(wanted, rules.veto)}
                    </p>
                    <div className="flex gap-2">
                        <button
                            type="button"
                            className={cn(actionClass, "min-w-0 flex-1")}
                            onClick={() => setWanted(null)}
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            className={cn(primaryClass, "min-w-0 flex-[2]")}
                            onClick={() => play(wanted)}
                        >
                            {ACTIONS[wanted].confirm}
                        </button>
                    </div>
                </Sheet>
            )}
        </div>
    );
};
