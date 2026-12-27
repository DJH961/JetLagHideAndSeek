import { useStore } from "@nanostores/react";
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
        return "The seekers get a random other question of the same category, and you answer that one. No cards for this one.";
    }
    return veto === "block"
        ? "No answer and no cards. The question counts as asked and is out for the rest of the round."
        : "No answer and no cards. The question counts as asked. The seekers may ask it again at double cost.";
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
        <div className="flex flex-wrap gap-2">
            {offered.map((action) => (
                <button
                    key={action}
                    type="button"
                    className={cn(actionClass, "flex-auto text-[13px]")}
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
                    <p className="text-[15px]">{explain(wanted, rules.veto)}</p>
                    <button
                        type="button"
                        className={primaryClass}
                        onClick={() => play(wanted)}
                    >
                        {ACTIONS[wanted].confirm}
                    </button>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => setWanted(null)}
                    >
                        Cancel
                    </button>
                </Sheet>
            )}
        </div>
    );
};
