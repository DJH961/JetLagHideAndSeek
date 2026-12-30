/** The hider's hand, when the app deals the cards. */
import { useStore } from "@nanostores/react";
import { ChevronRight, Skull, Undo2 } from "lucide-react";
import {
    type ComponentProps,
    type ReactNode,
    useEffect,
    useState,
} from "react";

import { Compose } from "@/components/curses/PlayCurse";
import { Move } from "@/components/curses/Powerups";
import { LayTrap } from "@/components/curses/Traps";
import {
    actionClass,
    curseClass,
    discardClass,
    primaryClass,
} from "@/components/hider/styles";
import { Sheet } from "@/components/share/parts";
import { NeedsYou, Pair } from "@/components/tabs/parts";
import { panelSize, showQuestion } from "@/lib/appearance";
import { curseCard, draftOf } from "@/lib/game/curses";
import {
    type CardKind,
    DECK_CURSES,
    deckNow,
    deckTask,
    discard,
    handLimit,
    kindId,
    kindOf,
    lostPlay,
    mayDraw,
    playSwap,
    priceOf,
    settleCurse,
    spend,
    takeBack,
    takeBackPlay,
} from "@/lib/game/hiderDeck";
import { asks, replies, sizeNow } from "@/lib/game/ledger";
import { resting } from "@/lib/game/resting";
import { mapPick } from "@/lib/mapOverlays";
import { cn } from "@/lib/utils";

import { cardGrid, CardPick, CardTile, HandTray, Tray } from "./CardTile";
import { DeckTask } from "./DeckTask";
import { held, putOff } from "./held";
import { casting, HeldCards } from "./Stage";

/** Cards a Duplicate can be played as; a Veto is played on its question. */
const canCopy = (kind: CardKind) =>
    kind.type === "curse" ||
    kind.type === "trap" ||
    !!kind.swap ||
    kind.id === "move";

/** Main's own sheet for a curse, which asks the hand for the price. */
const PlayCard = ({
    card,
    kind,
    others,
    onBack,
    onClose,
}: {
    /** The card which leaves the hand. */
    card: string;
    /** What it is played as. */
    kind: CardKind;
    others: string[];
    onBack: () => void;
    onClose: () => void;
}) => {
    const size = useStore(sizeNow);
    const [away, setAway] = useState(false);
    const picking = !!useStore(mapPick).pick;
    // Also when the tap on the map is cancelled there
    useEffect(() => {
        if (!picking) setAway(false);
    }, [picking]);
    const [paid, setPaid] = useState<string[]>([]);
    const [dud, setDud] = useState(false);
    const lose = () => {
        discard([card]);
        onClose();
    };
    const curse = curseCard(kind.id.replace(/^curse-/, ""));

    if (kind.type === "trap") {
        return (
            <LayTrap
                onClose={onClose}
                onLaid={(id) => spend(`q:trap-${id}`, kind.id, [card])}
            />
        );
    }
    if (kind.id === "move") {
        return (
            <Move
                onBack={onBack}
                onClose={onClose}
                // For good: the seekers have been told
                onPlayed={() => spend("q:game", kind.id, [card, ...others])}
            />
        );
    }
    if (curse) {
        return (
            <Sheet
                label={kind.name}
                onDismiss={dud ? lose : onClose}
                away={away}
            >
                <Compose
                    draft={draftOf(curse, size)}
                    pay={{
                        price: priceOf(curse),
                        others,
                        onRoll: (works) => setDud(!works),
                        onDud: lose,
                    }}
                    onBack={onBack}
                    onSent={(gone, id, waits) => {
                        spend(`q:curse-${id}`, kind.id, [card, ...gone]);
                        casting.set({ kind, waits });
                        onClose();
                    }}
                    hide={setAway}
                />
            </Sheet>
        );
    }
    const { discard: count, draw } = kind.swap!;
    return (
        <Sheet label={kind.name} onDismiss={onClose}>
            <h2 className="text-[17px] font-semibold">
                Discard {count}, then draw {draw}
            </h2>
            <CardPick
                cards={others}
                chosen={paid}
                purpose="discard"
                empty="You have no other cards."
                onChange={setPaid}
            />
            <button type="button" className={actionClass} onClick={onBack}>
                Back
            </button>
            <button
                type="button"
                className={discardClass}
                disabled={paid.length !== count}
                onClick={() => {
                    playSwap(card, kind, paid);
                    onClose();
                }}
            >
                Discard and draw
            </button>
        </Sheet>
    );
};

/** "Your cards, 4 of 6". */
export const useTitle = () => {
    const count = useStore(deckNow)?.hand.length ?? 0;
    const limit = useStore(handLimit);
    return `Your cards, ${count}${Number.isFinite(limit) ? ` of ${limit}` : ""}`;
};

/** What to do with a card which is not played by itself. */
const useHint = (kind: CardKind, others: string[]) => {
    const list = useStore(asks);
    const answered = useStore(replies);
    const open = list.find((a) => !answered.some((r) => r.key === a.key));
    const rest = useStore(resting);
    const draws = useStore(mayDraw);
    if (rest) return { text: "Rest. Cards are played when it is over." };
    switch (kind.id) {
        case "veto":
        case "randomize":
            return open
                ? { text: "It is played on the open question.", open }
                : { text: "Keep it for a question you do not like." };
        case "discard-me":
            return { text: "Choose it when a curse asks for discarded cards." };
        case "duplicate":
            return others.some((c) => canCopy(kindOf(c)))
                ? null
                : { text: "At the end it copies your best time bonus." };
    }
    if (kind.type === "curse" && !curseCard(kind.id.replace(/^curse-/, ""))) {
        return { text: "What it says is not loaded yet." };
    }
    if (kind.type === "bonus") {
        return { text: "Hold on to it until they find you." };
    }
    if (kind.type === "nothing") return { text: "It only takes up room." };
    if (kind.swap && !draws) return { text: "Empty Mind: no more draws." };
    if (kind.swap && others.length < kind.swap.discard) {
        return { text: "You have too few other cards for it." };
    }
    return null;
};

const Held = ({
    card,
    kind,
    from,
    hand,
}: {
    card: string;
    kind: CardKind;
    from?: DOMRect;
    hand: string[];
}) => {
    const [step, setStep] = useState<"look" | "play" | "copy">("look");
    const others = hand.filter((c) => c !== card);
    const hint = useHint(kind, others);
    const title = useTitle();
    const pile = useStore(deckNow)?.pile;
    const close = () => held.set(null);

    if (step === "play") {
        return (
            <PlayCard
                card={card}
                kind={kind}
                others={others}
                onBack={() => setStep("look")}
                onClose={close}
            />
        );
    }
    if (step === "copy") {
        return (
            <Sheet label="Duplicate" onDismiss={close}>
                <h2 className="text-[17px] font-semibold">
                    Play it as a copy of
                </h2>
                <Tray className={cardGrid}>
                    {others
                        .filter((c) => canCopy(kindOf(c)))
                        .map((c) => (
                            <CardTile
                                key={c}
                                card={c}
                                onTap={(e) =>
                                    held.set({
                                        card,
                                        as: kindOf(c),
                                        from: e.currentTarget.getBoundingClientRect(),
                                    })
                                }
                            />
                        ))}
                </Tray>
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => setStep("look")}
                >
                    Back
                </button>
            </Sheet>
        );
    }

    const play = () => {
        if (kind.id === "duplicate") return setStep("copy");
        // Nothing to choose, so it draws at once
        if (kind.swap && !kind.swap.discard) {
            playSwap(card, kind, []);
            return close();
        }
        setStep("play");
    };
    const copy = kindId(card) !== kind.id;
    let main: ReactNode;
    if (hint?.open) {
        main = (
            <button
                type="button"
                className={primaryClass}
                onClick={() => {
                    panelSize.set("half");
                    showQuestion(hint.open!.key, "questions");
                    close();
                }}
            >
                To the question
            </button>
        );
    } else {
        // Always there, so that no button moves while flicking through
        main = (
            <button
                type="button"
                className={kind.type === "curse" ? curseClass : primaryClass}
                disabled={!!hint}
                onClick={play}
            >
                {kind.type === "curse" && (
                    <Skull aria-hidden className="size-4 shrink-0" />
                )}
                {kind.id === "duplicate"
                    ? "Play as a copy"
                    : kind.type === "curse"
                      ? "Play this curse"
                      : "Play"}
            </button>
        );
    }
    return (
        <HeldCards
            // A Duplicate as a copy stands alone
            title={copy ? "Duplicate" : title}
            hand={copy ? undefined : hand}
            kinds={copy ? [kind] : hand.map(kindOf)}
            at={copy ? 0 : hand.indexOf(card)}
            from={from}
            onAt={(i) => held.set({ card: hand[i], as: kindOf(hand[i]) })}
            onClose={close}
        >
            {/* Always there, so that nothing moves while flicking through */}
            <p className="min-h-5 px-4 text-[13px] tabular-nums text-muted-foreground">
                {hint?.text ??
                    (pile && !copy && `${pile.length} left in the deck.`)}
            </p>
            <Pair className="mx-2">
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => {
                        discard([card]);
                        close();
                    }}
                >
                    Discard
                </button>
                {main}
            </Pair>
        </HeldCards>
    );
};

/** The card held up or being played, wherever it was opened. */
export const HeldNow = () => {
    const open = useStore(held);
    const hand = useStore(deckNow)?.hand;
    return open && hand?.includes(open.card) ? (
        <Held
            // Flicking through the hand keeps it open
            key={
                kindId(open.card) === open.as.id
                    ? "hand"
                    : `${open.card} ${open.as.id}`
            }
            card={open.card}
            kind={open.as}
            from={open.from}
            hand={hand}
        />
    ) : null;
};

/** Cards which lay in the hand already; coming back to it keeps them still. */
const seen = new Set<string>();

const HandTile = (props: ComponentProps<typeof CardTile>) => {
    const [fresh] = useState(() => seen.size > 0 && !seen.has(props.card));
    useEffect(() => {
        seen.add(props.card);
    }, [props.card]);
    return <CardTile {...props} fresh={fresh} />;
};

export const Hand = () => {
    const deck = useStore(deckNow);
    const limit = useStore(handLimit);
    const title = useTitle();
    const task = useStore(deckTask);
    const lost = useStore(lostPlay);
    const [settling, setSettling] = useState(false);
    if (!deck) return null;
    const { hand, pile, offer, slip } = deck;
    const waiting = !!offer || hand.length > limit;
    const take = (card: string, from?: DOMRect) =>
        held.set({ card, as: kindOf(card), from });
    const undo = !lost && !!slip?.length;

    return (
        <section
            aria-label="Your cards"
            className="flex shrink-0 flex-col gap-2"
        >
            {lost && (
                <NeedsYou
                    icon={Undo2}
                    title={kindOf(lost.kind).name}
                    text="It was not played after all."
                    action={
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => takeBackPlay(lost.by)}
                        >
                            Take back
                        </button>
                    }
                />
            )}
            {task && !offer && (
                <NeedsYou
                    icon={Skull}
                    title={kindOf(`curse-${task.card}`).name}
                    action={
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={() =>
                                task.card === "empty-mind" ||
                                task.card === "prophet"
                                    ? setSettling(true)
                                    : settleCurse(task)
                            }
                        >
                            {DECK_CURSES[task.card].button}
                        </button>
                    }
                />
            )}
            {waiting && (
                <button
                    type="button"
                    className={cn(primaryClass, "mx-2")}
                    onClick={() => putOff.set("")}
                >
                    {offer ? "Choose from your draw" : "Too many: discard"}
                </button>
            )}
            <div className="flex flex-col">
                <div className="flex min-h-11 items-center gap-1 pl-4 pr-2">
                    <h3 className="min-w-0 flex-1 text-[13px] font-semibold tabular-nums">
                        {title}
                    </h3>
                    {undo && (
                        <button
                            type="button"
                            className={cn(actionClass, "text-[13px]")}
                            onClick={takeBack}
                        >
                            <Undo2 aria-hidden className="size-4" />
                            Undo discard
                        </button>
                    )}
                    {hand.length > 0 && (
                        <button
                            type="button"
                            aria-label="Open your cards"
                            className="flex min-h-11 items-center gap-1 rounded-md pl-2 text-[13px] text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() => take(hand[0])}
                        >
                            Open
                            <ChevronRight aria-hidden className="size-5" />
                        </button>
                    )}
                </div>
                <HandTray count={hand.length}>
                    {hand.map((card) => (
                        <HandTile
                            key={card}
                            card={card}
                            mini
                            onTap={(e) =>
                                take(
                                    card,
                                    e.currentTarget.getBoundingClientRect(),
                                )
                            }
                        />
                    ))}
                </HandTray>
            </div>
            {hand.length === 0 && (
                <p className="px-4 text-[13px] tabular-nums text-muted-foreground">
                    You draw cards when you answer questions.
                    {pile && ` ${pile.length} are left in the deck.`}
                </p>
            )}
            {settling && task && pile && (
                <DeckTask
                    task={task}
                    pile={pile}
                    onClose={() => setSettling(false)}
                />
            )}
        </section>
    );
};
