/** A power-up or trap leaves the hand; curses have their own, larger exit, if cards move. */
import { useStore } from "@nanostores/react";
import { type CSSProperties, useEffect, useRef, useState } from "react";

import { type CardKind, deckNow, kindOf } from "@/lib/game/hiderDeck";

import { GameCard } from "./GameCard";
import { isCalm } from "./motion";
import { Burst, colourOf } from "./Opening";
import { casting } from "./Stage";

const SHOWN_MS = 1300;

/** Nothing waits for it, and taps go through. */
const Leaving = ({
    kind,
    text = `${kind.name} played`,
    onEnd,
}: {
    kind: CardKind;
    text?: string;
    onEnd: () => void;
}) => {
    useEffect(() => {
        const timer = setTimeout(onEnd, SHOWN_MS);
        return () => clearTimeout(timer);
    }, []);
    return (
        <div
            className="jl-sendoff"
            style={{ "--glow": colourOf(kind) } as CSSProperties}
        >
            <Burst rank="plain" />
            <div className="w-36">
                <GameCard kind={kind} />
            </div>
            <p role="status">{text}</p>
        </div>
    );
};

export const SendOff = () => {
    const played = useStore(deckNow)?.played;
    const last = played?.at(-1);
    const count = played?.length ?? 0;
    const before = useRef(count);
    const [card, setCard] = useState<string | null>(null);
    useEffect(() => {
        // Not what was played before the app opened, nor when one is undone
        if (count > before.current && last) {
            const [first] = last.cards;
            if (first && kindOf(last.kind).type !== "curse") setCard(last.kind);
        }
        before.current = count;
    }, [count]);
    const curse = useStore(casting);
    if (curse && isCalm()) {
        return (
            <Leaving
                key={count}
                kind={curse.kind}
                text={curse.waits ? "Waits for the answer" : "They are cursed"}
                onEnd={() => casting.set(null)}
            />
        );
    }
    return (
        card && (
            <Leaving
                key={count}
                kind={kindOf(card)}
                onEnd={() => setCard(null)}
            />
        )
    );
};
