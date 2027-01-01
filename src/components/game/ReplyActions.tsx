import { useStore } from "@nanostores/react";
import { useState } from "react";

import { RulesIcon } from "@/components/cards/RulesIcon";
import { useEdition } from "@/components/cards/shared";
import { ProofPicker } from "@/components/curses/ProofPicker";
import {
    actionClass,
    boxClass,
    checkClass,
    primaryClass,
} from "@/components/hider/styles";
import {
    Ban,
    CircleSlash,
    Layers,
    Lock,
    type LucideIcon,
    Repeat2,
    Shuffle,
    Timer,
} from "@/components/icons";
import { Sheet } from "@/components/share/parts";
import { gildedFor, gildedUsed } from "@/lib/game/curseEffects";
import { lift } from "@/lib/game/curses";
import { poolFor } from "@/lib/game/draw";
import {
    cardFor,
    dealtBy,
    deckNow,
    spend,
    usesDeck,
} from "@/lib/game/hiderDeck";
import { asks, gameClock, houseRules, replies, reply } from "@/lib/game/ledger";
import type { HouseRules, Outcome, PhotoRef } from "@/lib/game/model";
import { playWithProof, type Upload } from "@/lib/game/proof";
import { standstill } from "@/lib/game/resting";
import { hider } from "@/lib/hider";
import { undoSent } from "@/lib/hiderController";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

import { CardFace } from "./CardCount";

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
        confirm: "I cannot answer",
        label: "Cannot answer",
    },
};

const CARDS = { veto: Ban, randomize: Shuffle };

const Icon = ({ action }: { action: keyof typeof CARDS }) => {
    const Shape = CARDS[action];
    return <Shape aria-hidden className="size-4 shrink-0" />;
};

/** What a card does, one thing for each line. */
const effects = (
    action: keyof typeof CARDS,
    rules: HouseRules,
): [LucideIcon, string][] =>
    action === "randomize"
        ? [
              [
                  Shuffle,
                  rules.randomizeSame === false
                      ? "A different question replaces it"
                      : "A random question replaces it, maybe the same",
              ],
              [
                  Timer,
                  rules.randomizeTime === "rest"
                      ? "Only your time left"
                      : "New answer time",
              ],
              [Layers, "You draw cards for the new question"],
          ]
        : [
              [CircleSlash, "No answer, no cards"],
              rules.veto === "block"
                  ? [Lock, "Out for the rest of the round"]
                  : [Repeat2, "They may ask again at double cost"],
          ];

/** For hiders: Veto and Randomize for one open question. */
export const ReplyActions = ({ askKey }: { askKey: number }) => {
    const enabled = useStore(hider).enabled;
    const inRoom = !!useStore(room);
    const clock = useStore(gameClock);
    const rules = useStore(houseRules);
    const replied = useStore(replies).some((r) => r.key === askKey);
    const ask = useStore(asks).find((a) => a.key === askKey);
    const [wanted, setWanted] = useState<Action | null>(null);
    const [proof, setProof] = useState<PhotoRef>();
    const [upload, setUpload] = useState<Upload>();
    const edition = useEdition();
    const dealt = useStore(usesDeck);
    const elsewhere = useStore(dealtBy) !== null;
    const hand = useStore(deckNow)?.hand ?? [];
    const copy = cardFor(hand, "duplicate");
    const [asCopy, setAsCopy] = useState(false);
    const stopped = useStore(standstill);
    if (!enabled || !(inRoom || clock) || !ask || replied) return null;
    if (stopped) {
        return (
            <p className="text-[15px] font-semibold">
                {stopped.kind === "rest" ? "Rest" : "Paused"}. You can answer
                when the game goes on, your time stands still.
            </p>
        );
    }

    // Under the printed rule there must be another one to draw
    const kept =
        wanted === "randomize" &&
        rules.randomizeSame === false &&
        poolFor(askKey, edition).length === 0;

    const offered: Action[] = [
        "veto",
        "randomize",
        ...(ask.type === "photo" ? ["cannot" as const] : []),
    ];
    const open = (action: Action | null) => {
        setProof(undefined);
        setUpload(undefined);
        setAsCopy(false);
        setWanted(action);
    };
    const play = (action: Action) => {
        setWanted(null);
        // An answer still being worked out must not follow
        if (hider.get().sent[askKey]) undoSent(askKey);
        const card = action !== "cannot";
        playWithProof(
            askKey,
            action,
            { label: ACTIONS[action].label },
            card ? proof : undefined,
            card ? upload : undefined,
        );
        const spent = asCopy ? copy : cardFor(hand, action);
        if (dealt && card && spent) {
            spend(`q:reply-${askKey}`, action, [spent]);
        }
    };

    const gilded = gildedFor(askKey);
    const playGilded = () => {
        if (!gilded) return;
        if (hider.get().sent[askKey]) undoSent(askKey);
        reply(askKey, "veto", {
            label: "Vetoed",
            reward: { draw: 3, keep: 3 },
        });
        gildedUsed(gilded.id);
        lift(gilded.id);
    };

    return (
        // Apart from sending, so that nobody plays a card by mistake
        <div className="flex flex-wrap gap-2 border-t border-border pt-1.5">
            {gilded && (
                <button
                    type="button"
                    className={cn(primaryClass, "w-full")}
                    onClick={playGilded}
                >
                    Secret question: veto, draw 3, keep 3
                </button>
            )}
            {offered.map((action) => (
                <button
                    key={action}
                    type="button"
                    className={cn(
                        actionClass,
                        "min-h-10 min-w-0 flex-auto border-border px-2 py-1 text-[13px] font-medium leading-tight",
                    )}
                    disabled={
                        action !== "cannot" &&
                        (elsewhere || (dealt && !cardFor(hand, action)))
                    }
                    onClick={() => open(action)}
                >
                    {action !== "cannot" && <Icon action={action} />}
                    {ACTIONS[action].button}
                </button>
            ))}
            {wanted && (
                <Sheet
                    label={ACTIONS[wanted].title}
                    onDismiss={() => open(null)}
                >
                    <div className="flex items-center gap-2">
                        <h2 className="min-w-0 flex-1 text-[17px] font-semibold">
                            {ACTIONS[wanted].title}
                        </h2>
                        {wanted !== "cannot" && <RulesIcon section="veto" />}
                    </div>
                    {wanted === "cannot" ? (
                        <p className="text-[15px]">
                            Only if the subject is not in your zone, or a photo
                            is impossible in the endgame. It counts as an
                            answer, so you draw your cards.
                        </p>
                    ) : (
                        <div className="flex items-center gap-4">
                            <CardFace
                                icon={CARDS[wanted]}
                                name={ACTIONS[wanted].button}
                            />
                            {kept ? (
                                <p className="min-w-0 text-[15px]">
                                    No other one is left. Answer this one.
                                </p>
                            ) : (
                                <ul className="flex min-w-0 flex-col gap-2.5 text-[15px] leading-tight">
                                    {effects(wanted, rules).map(
                                        ([Line, text]) => (
                                            <li
                                                key={text}
                                                className="flex items-center gap-2.5"
                                            >
                                                <Line
                                                    aria-hidden
                                                    className="size-5 shrink-0 text-muted-foreground"
                                                />
                                                {text}
                                            </li>
                                        ),
                                    )}
                                </ul>
                            )}
                        </div>
                    )}
                    {dealt && copy && wanted !== "cannot" && (
                        <label className={checkClass}>
                            <input
                                type="checkbox"
                                className={boxClass}
                                checked={asCopy}
                                onChange={(e) => setAsCopy(e.target.checked)}
                            />
                            Play your Duplicate as a copy, keep this card
                        </label>
                    )}
                    {wanted !== "cannot" && inRoom && !dealt && (
                        <ProofPicker onPhoto={setProof} onUpload={setUpload} />
                    )}
                    <div className="flex gap-2">
                        <button
                            type="button"
                            className={cn(actionClass, "min-w-0 flex-1")}
                            onClick={() => open(null)}
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            className={cn(primaryClass, "min-w-0 flex-[2]")}
                            disabled={kept}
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
