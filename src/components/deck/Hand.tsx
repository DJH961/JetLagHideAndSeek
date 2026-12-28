/** The hider's hand, when the app deals the cards. */
import { useStore } from "@nanostores/react";
import { Undo2 } from "lucide-react";
import { useState } from "react";

import { Compose } from "@/components/curses/PlayCurse";
import { LayTrap } from "@/components/curses/Traps";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { Note, Sheet } from "@/components/share/parts";
import { curseCard, draftOf } from "@/lib/game/curses";
import {
    canTakeBack,
    type CardKind,
    deckNow,
    discard,
    handLimit,
    kindOf,
    playSwap,
    priceOf,
    takeBack,
} from "@/lib/game/hiderDeck";
import { sizeNow } from "@/lib/game/ledger";
import { playMove } from "@/lib/game/requests";
import { hider, runningEndgame } from "@/lib/hider";
import { zoneState } from "@/lib/hiderController";
import { cn } from "@/lib/utils";

import { cardGrid, CardPick, CardTile, useCardName } from "./CardTile";
import { putOff } from "./DeckDraw";

/** Cards a Duplicate can be played as; a Veto is played on its question. */
const canCopy = (kind: CardKind) =>
    kind.type === "curse" ||
    kind.type === "trap" ||
    !!kind.swap ||
    kind.id === "move";

const Play = ({
    card,
    kind,
    hand,
    onCopy,
    onClose,
}: {
    /** The card which leaves the hand. */
    card: string;
    /** What it is played as. */
    kind: CardKind;
    hand: string[];
    onCopy: (kind: CardKind) => void;
    onClose: () => void;
}) => {
    const size = useStore(sizeNow);
    const me = useStore(hider);
    const zone = useStore(zoneState);
    const nameOf = useCardName();
    const [paid, setPaid] = useState<string[]>([]);
    const [sure, setSure] = useState(false);
    const others = hand.filter((c) => c !== card);
    const curse = curseCard(kind.id.replace(/^curse-/, ""));

    if (kind.type === "trap") {
        return (
            <LayTrap
                onClose={onClose}
                onLaid={(id) => discard([card], `q:trap-${id}`)}
            />
        );
    }

    const discardButton = (
        <button
            type="button"
            className={actionClass}
            onClick={() => {
                discard([card]);
                onClose();
            }}
        >
            Discard
        </button>
    );

    if (kind.type === "curse" && curse) {
        return (
            <Sheet label={kind.name} onDismiss={onClose}>
                <Compose
                    draft={draftOf(curse, size)}
                    pay={{ price: priceOf(curse), others }}
                    onBack={onClose}
                    onSent={(gone, id) => {
                        discard([card, ...gone], `q:curse-${id}`);
                        onClose();
                    }}
                />
            </Sheet>
        );
    }

    const endgame = !!runningEndgame(me);
    const move = kind.id === "move";
    const copies = others.filter((c) => canCopy(kindOf(c)));
    return (
        <Sheet label={nameOf(card)} onDismiss={onClose}>
            <h2 className="text-[17px] font-semibold">
                {kind.type === "bonus"
                    ? `${kind.name} ${nameOf(card)}`
                    : kind.name}
            </h2>
            <p className="text-[15px]">{kind.text}</p>
            {(kind.id === "veto" || kind.id === "randomize") && (
                <Note>Play it below the question it is for.</Note>
            )}
            {kind.id === "duplicate" && (
                <>
                    {copies.length > 0 && <Note>Play it as a copy of:</Note>}
                    <div className={cardGrid}>
                        {copies.map((c) => (
                            <CardTile
                                key={c}
                                card={c}
                                onTap={() => onCopy(kindOf(c))}
                            />
                        ))}
                    </div>
                </>
            )}
            {!!kind.swap?.discard && (
                <CardPick
                    cards={others}
                    chosen={paid}
                    empty="You have no other cards."
                    onChange={setPaid}
                />
            )}
            {move && (endgame || zone === "free") && (
                <Note>
                    {endgame
                        ? "Not allowed in the endgame."
                        : "You can still move without it."}
                </Note>
            )}
            {discardButton}
            {kind.swap && (
                <button
                    type="button"
                    className={primaryClass}
                    disabled={paid.length !== kind.swap.discard}
                    onClick={() => {
                        playSwap(card, kind, paid);
                        onClose();
                    }}
                >
                    Play
                </button>
            )}
            {move && (
                <button
                    type="button"
                    className={primaryClass}
                    disabled={endgame || zone === "free"}
                    onClick={() => {
                        if (!sure) return setSure(true);
                        playMove();
                        // For good: the clock and the seekers wait for it
                        discard(hand, "q:game");
                        onClose();
                    }}
                >
                    {sure ? "Sure? Your hand goes" : "Play"}
                </button>
            )}
        </Sheet>
    );
};

export const Hand = () => {
    const deck = useStore(deckNow);
    const limit = useStore(handLimit);
    const back = useStore(canTakeBack);
    const [open, setOpen] = useState<{ card: string; as: CardKind } | null>(
        null,
    );
    if (!deck) return null;
    const { hand, pile, offer } = deck;
    const waiting = !!offer || hand.length > limit;

    return (
        <section aria-label="Your cards" className="flex flex-col gap-2">
            <div className="flex min-h-11 items-center gap-2">
                <div className="min-w-0 flex-1">
                    <h3 className="text-[15px] font-semibold tabular-nums">
                        Your cards, {hand.length}
                        {Number.isFinite(limit) && ` of ${limit}`}
                    </h3>
                    {pile && (
                        <p className="text-[13px] tabular-nums text-muted-foreground">
                            {pile.length} left in the deck
                        </p>
                    )}
                </div>
                {back && (
                    <button
                        type="button"
                        className={cn(actionClass, "shrink-0 text-[13px]")}
                        onClick={takeBack}
                    >
                        <Undo2 aria-hidden className="size-4" />
                        Take back
                    </button>
                )}
            </div>
            {waiting && (
                <button
                    type="button"
                    className={primaryClass}
                    onClick={() => putOff.set("")}
                >
                    {offer ? "Choose from your draw" : "Too many: discard"}
                </button>
            )}
            {hand.length === 0 ? (
                <Note>You draw cards when you answer questions.</Note>
            ) : (
                <div className={cardGrid}>
                    {hand.map((card) => (
                        <CardTile
                            key={card}
                            card={card}
                            onTap={() => setOpen({ card, as: kindOf(card) })}
                        />
                    ))}
                </div>
            )}
            {open && hand.includes(open.card) && (
                <Play
                    key={`${open.card} ${open.as.id}`}
                    card={open.card}
                    kind={open.as}
                    hand={hand}
                    onCopy={(as) => setOpen({ card: open.card, as })}
                    onClose={() => setOpen(null)}
                />
            )}
        </section>
    );
};
