/** For hiders: the cards which are neither a curse nor a time bonus. */
import { useStore } from "@nanostores/react";
import { useState } from "react";

import { cardGrid, Tray } from "@/components/deck/CardTile";
import { GameCard } from "@/components/deck/GameCard";
import {
    actionClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { Minus, Plus, X } from "@/components/icons";
import { Note, Sheet } from "@/components/share/parts";
import { panel, panelSize } from "@/lib/appearance";
import { extraCards, realHandLimit, setExtraCards } from "@/lib/game/hand";
import { kindOf } from "@/lib/game/hiderDeck";
import {
    asks,
    gameClock,
    gameNow,
    hidesAlone,
    replies,
    second,
    sizeNow,
} from "@/lib/game/ledger";
import { MOVE_MINUTES, moveProblem, playMove } from "@/lib/game/move";
import { hider, hidesLocation, runningEndgame } from "@/lib/hider";
import { endgame } from "@/lib/share/endgame";

import { Fold } from "./parts";
import { RulesIcon } from "./RulesIcon";
import { LayTrap } from "./Traps";

const Head = ({
    title,
    rules,
    onClose,
}: {
    title: string;
    rules?: string;
    onClose: () => void;
}) => (
    <div className="flex items-center gap-1">
        <h2 className="min-w-0 flex-1 text-[17px] font-semibold">{title}</h2>
        {rules && <RulesIcon section={rules} />}
        <button
            type="button"
            aria-label="Close"
            className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={onClose}
        >
            <X aria-hidden className="size-5" />
        </button>
    </div>
);

export const Move = ({
    onBack,
    onClose,
    onPlayed,
}: {
    onBack: () => void;
    onClose: () => void;
    onPlayed?: () => void;
}) => {
    useStore(second);
    useStore(gameClock);
    useStore(asks);
    useStore(replies);
    const me = useStore(hider);
    const alone = useStore(hidesAlone);
    const { station } = me;
    const secret = useStore(hidesLocation);
    const near = useStore(endgame).length > 0 || !!runningEndgame(me);
    const size = useStore(sizeNow);
    const [minutes, setMinutes] = useState(MOVE_MINUTES[size]);
    const [refused, setRefused] = useState(false);
    const problem = moveProblem(near, gameNow());
    return (
        <Sheet label="Move" onDismiss={onClose}>
            <Head title="Move" onClose={onClose} />
            {problem ? (
                <p role="alert" className="text-[17px] font-semibold">
                    {problem}
                </p>
            ) : (
                <>
                    <p className="text-[17px]">
                        {alone
                            ? "Tell the seekers that you were at"
                            : "The seekers are told that you were at"}{" "}
                        <b>{secret ? "your station" : station!.name}</b>. You
                        then have {minutes || "…"} min to hide in another zone.
                    </p>
                    <ul className="flex list-disc flex-col gap-1 pl-5 text-[15px]">
                        <li>Discard your whole hand.</li>
                        <li>
                            The clock stands still. The seekers stay where they
                            are and ask nothing.
                        </li>
                        <li>Answers from before no longer count.</li>
                    </ul>
                    <label className="flex items-center gap-2 text-[15px]">
                        <span className="min-w-0 flex-1">Minutes to move</span>
                        <span className="w-24 shrink-0">
                            <input
                                type="number"
                                inputMode="numeric"
                                min={1}
                                className={`${inputClass} w-24`}
                                value={minutes || ""}
                                onChange={(e) =>
                                    setMinutes(Number(e.target.value))
                                }
                            />
                        </span>
                    </label>
                </>
            )}
            {refused && <Note>The clock could not be stopped. Try again.</Note>}
            <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                <button type="button" className={actionClass} onClick={onBack}>
                    Back
                </button>
                {!problem && (
                    <button
                        type="button"
                        className={primaryClass}
                        disabled={!(minutes > 0)}
                        onClick={() => {
                            if (!playMove(minutes)) return setRefused(true);
                            onPlayed?.();
                            panelSize.set("half");
                            panel.set("hider");
                            onClose();
                        }}
                    >
                        Tell them and move
                    </button>
                )}
            </div>
        </Sheet>
    );
};

/** The faces help to find the real card. */
const CARDS = [
    { id: "trap", name: "Time trap" },
    { id: "move", name: "Move" },
    { id: "hand", name: "Bigger hand" },
] as const;
const FACES = {
    trap: kindOf("time-trap"),
    move: kindOf("move"),
    hand: { ...kindOf("expand-1"), name: "Bigger hand" },
};

export const Powerups = ({ onClose }: { onClose: () => void }) => {
    const [open, setOpen] = useState<"trap" | "move" | "hand" | null>(null);
    useStore(gameClock);
    const extra = useStore(extraCards);
    const limit = useStore(realHandLimit);
    if (open === "trap") return <LayTrap onClose={onClose} />;
    if (open === "move") {
        return <Move onBack={() => setOpen(null)} onClose={onClose} />;
    }
    const bigger = open === "hand" || extra > 0;
    return (
        <Sheet label="Powerups" onDismiss={onClose}>
            <Head
                title="Which card do you play?"
                rules="cards"
                onClose={onClose}
            />
            <Tray className={cardGrid}>
                {CARDS.map(({ id, name }) => (
                    <button
                        key={id}
                        type="button"
                        aria-label={name}
                        aria-expanded={id === "hand" ? bigger : undefined}
                        className="min-w-0 rounded focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring"
                        onClick={() => setOpen(id === open ? null : id)}
                    >
                        <GameCard kind={FACES[id]} />
                    </button>
                ))}
            </Tray>
            {bigger && (
                <div className="flex min-h-[52px] items-center gap-1">
                    <p className="min-w-0 flex-1 text-[15px] leading-tight">
                        <b className="font-semibold">Draw 1 or 2, expand</b>
                        <span className="block text-[13px] tabular-nums text-muted-foreground">
                            You can hold {limit} cards
                        </span>
                    </p>
                    <button
                        type="button"
                        className={actionClass}
                        aria-label="Hold one card less"
                        disabled={extra === 0}
                        onClick={() => setExtraCards(extra - 1)}
                    >
                        <Minus aria-hidden className="size-4" />
                    </button>
                    <button
                        type="button"
                        className={actionClass}
                        aria-label="Hold one card more"
                        onClick={() => setExtraCards(extra + 1)}
                    >
                        <Plus aria-hidden className="size-4" />
                    </button>
                </div>
            )}
            <Fold
                title={
                    <>
                        <b className="block font-semibold">Other cards</b>
                        <span className="block text-[13px] text-muted-foreground">
                            Veto, Randomize, Discard, Duplicate
                        </span>
                    </>
                }
            >
                <ul className="flex list-disc flex-col gap-1 pb-2 pl-5 text-[15px]">
                    <li>
                        Veto and Randomize: on the open question, in place of an
                        answer.
                    </li>
                    <li>
                        Discard 1, 2 or 3: then draw one card more than you
                        discarded.
                    </li>
                    <li>
                        Discard me: pays the whole cost of one curse, if that
                        cost is discarding cards.
                    </li>
                    <li>Nothing: cannot be played nor pay for anything.</li>
                    <li>
                        Duplicate: becomes a copy of any card in your hand, also
                        of a time bonus at the end.
                    </li>
                    <li>
                        Time bonus: counts if it is in your hand when you are
                        found. The app asks for it then.
                    </li>
                </ul>
            </Fold>
        </Sheet>
    );
};
