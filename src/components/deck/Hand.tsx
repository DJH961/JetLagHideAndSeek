/** The hider's hand, when the app deals the cards. */
import { useStore } from "@nanostores/react";
import { Undo2 } from "lucide-react";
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
    discardClass,
    primaryClass,
} from "@/components/hider/styles";
import { Note, Sheet } from "@/components/share/parts";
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

import { cardGrid, CardPick, CardTile, Tray } from "./CardTile";
import { DeckTask } from "./DeckTask";
import { held, putOff } from "./held";
import { casting, HeldCards } from "./Stage";

const pair = "flex gap-2 [&>button]:min-w-0 [&>button]:flex-1 [&>button]:px-2";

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
                className={primaryClass}
                disabled={!!hint}
                onClick={play}
            >
                {kind.id === "duplicate" ? "Play as a copy" : "Play"}
            </button>
        );
    }
    return (
        <HeldCards
            // A Duplicate as a copy stands alone
            kinds={kindId(card) === kind.id ? hand.map(kindOf) : [kind]}
            at={kindId(card) === kind.id ? hand.indexOf(card) : 0}
            from={from}
            onAt={(i) => held.set({ card: hand[i], as: kindOf(hand[i]) })}
            onClose={close}
        >
            <p className="min-h-11 content-center">{hint?.text}</p>
            {/* The app's own buttons, readable over the dark in both themes */}
            <div className={pair}>
                <button type="button" className={actionClass} onClick={close}>
                    Back
                </button>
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
            </div>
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
    const task = useStore(deckTask);
    const lost = useStore(lostPlay);
    const [settling, setSettling] = useState(false);
    if (!deck) return null;
    const { hand, pile, offer, slip } = deck;
    // Full rows, also where nothing limits the hand
    const slots = Number.isFinite(limit) ? Math.max(0, limit - hand.length) : 0;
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
                {!lost && !!slip?.length && (
                    <button
                        type="button"
                        className={cn(actionClass, "shrink-0 text-[13px]")}
                        onClick={takeBack}
                    >
                        <Undo2 aria-hidden className="size-4" />
                        Undo discard
                    </button>
                )}
            </div>
            {lost && (
                <div className="flex items-center gap-2 rounded-md border border-primary p-2">
                    <p className="min-w-0 flex-1 text-[13px]">
                        <b className="block text-[15px]">
                            {kindOf(lost.kind).name}
                        </b>
                        It was not played after all.
                    </p>
                    <button
                        type="button"
                        className={cn(actionClass, "shrink-0 text-[13px]")}
                        onClick={() => takeBackPlay(lost.by)}
                    >
                        <Undo2 aria-hidden className="size-4" />
                        Take back
                    </button>
                </div>
            )}
            {task && !offer && (
                <div className="flex items-center gap-2 rounded-md border border-primary p-2">
                    <b className="min-w-0 flex-1 text-[15px]">
                        {kindOf(`curse-${task.card}`).name}
                    </b>
                    <button
                        type="button"
                        className={cn(primaryClass, "shrink-0 text-[13px]")}
                        onClick={() =>
                            task.card === "empty-mind" ||
                            task.card === "prophet"
                                ? setSettling(true)
                                : settleCurse(task)
                        }
                    >
                        {DECK_CURSES[task.card].button}
                    </button>
                </div>
            )}
            {waiting && (
                <button
                    type="button"
                    className={primaryClass}
                    onClick={() => putOff.set("")}
                >
                    {offer ? "Choose from your draw" : "Too many: discard"}
                </button>
            )}
            {hand.length === 0 && (
                <Note>You draw cards when you answer questions.</Note>
            )}
            {/* All six in one row, so that the whole hand is in sight */}
            <Tray className="grid grid-cols-6 gap-1.5 !px-2 !py-2.5">
                {hand.map((card) => (
                    <HandTile
                        key={card}
                        card={card}
                        mini
                        onTap={(e) =>
                            held.set({
                                card,
                                as: kindOf(card),
                                from: e.currentTarget.getBoundingClientRect(),
                            })
                        }
                    />
                ))}
                {Array.from({ length: slots }, (_, i) => (
                    <div key={i} aria-hidden className="jl-slot" />
                ))}
            </Tray>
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
