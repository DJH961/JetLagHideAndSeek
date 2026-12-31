/** Drawn cards are turned over one by one, like a pack which is opened. */
import {
    type CSSProperties,
    type ReactNode,
    useEffect,
    useRef,
    useState,
} from "react";

import { actionClass, primaryClass } from "@/components/hider/styles";
import { type CardKind, kindOf } from "@/lib/game/hiderDeck";

import { useCardName } from "./CardTile";
import { CurseStar, tornEdges } from "./CurseStar";
import { CardBack, GameCard, WEDGES } from "./GameCard";
import { useModal } from "./Stage";

type Rank = "plain" | "rare" | "curse";

/** Common cards get a small burst, the good ones rays, curses the star. */
export const rankOf = (kind: CardKind): Rank => {
    if (kind.type === "curse") return "curse";
    if (kind.type === "nothing") return "plain";
    if (kind.type !== "bonus") return "rare";
    return kind.copies > 4 && !kind.percent ? "plain" : "rare";
};

/** How long the back lies there before it turns over by itself. */
const TEASE_MS: Record<Rank, number> = { plain: 480, rare: 750, curse: 1050 };
const TURN_MS = 110;
const AWAY_MS = 230;

export const colourOf = (kind: CardKind) =>
    kind.type === "bonus" && kind.id !== "time-black"
        ? WEDGES[kind.id]
        : "#f7c04a";

/** The hexagons of the cards, thrown out in all directions. */
export const Burst = ({ rank }: { rank: Rank }) => {
    const [count, far] = rank === "rare" ? [22, 62] : [10, 48];
    return (
        <span className="jl-burst">
            {Array.from({ length: count }, (_, i) => (
                <i
                    key={i}
                    style={
                        {
                            "--a": `${(i / count) * 360 + (i % 3) * 9}deg`,
                            "--far": `${far + ((i * 7) % 5) * 5}vmin`,
                            "--big": 0.6 + ((i * 5) % 4) * 0.25,
                        } as CSSProperties
                    }
                />
            ))}
        </span>
    );
};

export const Opening = ({
    label,
    cards,
    done,
    onDone,
    onSkip,
}: {
    label: string;
    cards: string[];
    /** The button on the last card. */
    done: string;
    onDone: () => void;
    /** All at once, and what follows as usual. */
    onSkip: () => void;
}) => {
    const ref = useModal();
    const nameOf = useCardName();
    const card = useRef<HTMLDivElement>(null);
    const slots = useRef<(HTMLSpanElement | null)[]>([]);
    const [nth, setNth] = useState(0);
    const [phase, setPhase] = useState<"back" | "turn" | "face" | "away">(
        "back",
    );
    const kind = kindOf(cards[nth]);
    const rank = rankOf(kind);
    const last = nth === cards.length - 1;

    useEffect(() => {
        if (phase === "face") {
            navigator.vibrate?.(rank === "curse" ? [40, 30, 120] : 25);
            return;
        }
        const [wait, then] = {
            back: [TEASE_MS[rank], () => setPhase("turn")] as const,
            turn: [TURN_MS, () => setPhase("face")] as const,
            away: [
                AWAY_MS,
                () => {
                    setNth(nth + 1);
                    setPhase("back");
                },
            ] as const,
        }[phase];
        const timer = setTimeout(then, wait);
        return () => clearTimeout(timer);
    }, [phase, nth]);

    const next = () => {
        if (phase === "back") return setPhase("turn");
        if (phase !== "face") return;
        if (last) return onDone();
        // Into its place in the row above
        const from = card.current?.getBoundingClientRect();
        const to = slots.current[nth]?.getBoundingClientRect();
        if (from && to) {
            card.current!.animate?.(
                [
                    {},
                    {
                        transform: `translate(${to.x + to.width / 2 - from.x - from.width / 2}px, ${to.y + to.height / 2 - from.y - from.height / 2}px) scale(${to.width / from.width})`,
                    },
                ],
                {
                    duration: AWAY_MS,
                    easing: "cubic-bezier(0.5, 0, 0.8, 0.6)",
                    fill: "forwards",
                },
            );
        }
        setPhase("away");
    };

    const open = phase === "face" || phase === "away";
    let shown: ReactNode;
    if (open) {
        shown = (
            <div
                className={rank === "curse" ? "jl-turned jl-torn" : "jl-turned"}
                style={rank === "curse" ? tornEdges : undefined}
            >
                <GameCard kind={kind} full />
            </div>
        );
    } else {
        shown = (
            <div className={phase === "turn" ? "jl-turning" : "jl-dealt"}>
                <div className={phase === "back" ? "jl-tease" : undefined}>
                    <CardBack />
                </div>
            </div>
        );
    }
    return (
        <dialog
            ref={ref}
            tabIndex={-1}
            aria-label={label}
            data-rank={rank}
            data-phase={phase}
            style={{ "--glow": colourOf(kind) } as CSSProperties}
            onCancel={(event) => {
                event.preventDefault();
                onSkip();
            }}
            onClick={(event) => {
                if (!(event.target as Element).closest("button")) next();
            }}
            className="jl-opening m-0 h-[100dvh] max-h-none w-screen max-w-none overflow-hidden bg-[#111a24] p-0 text-white outline-none backdrop:bg-black"
        >
            <div key={nth} aria-hidden className="jl-behind">
                {rank === "rare" && <span className="jl-rays" />}
                {rank === "curse" && open && <CurseStar />}
                {rank !== "curse" && open && <Burst rank={rank} />}
            </div>
            <div className="relative flex h-full flex-col items-center gap-3 px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-[calc(env(safe-area-inset-top)+1rem)]">
                <p className="text-[15px] font-semibold">{label}</p>
                {cards.length > 1 && (
                    <div className="flex h-16 justify-center gap-2">
                        {cards.map((c, i) => (
                            <span
                                key={c}
                                ref={(el) => {
                                    slots.current[i] = el;
                                }}
                                className="jl-slot h-full"
                            >
                                {i < nth && <GameCard kind={kindOf(c)} mini />}
                            </span>
                        ))}
                    </div>
                )}
                <div className="flex min-h-0 w-full flex-1 items-center justify-center">
                    <div
                        key={nth}
                        ref={card}
                        className="w-[min(74vw,19rem,46dvh)]"
                    >
                        {shown}
                    </div>
                </div>
                <p role="status" className="sr-only">
                    {open && nameOf(cards[nth])}
                </p>
                <div className="flex w-full max-w-sm gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                    {cards.length > 1 && (
                        <button
                            type="button"
                            className={actionClass}
                            onClick={onSkip}
                        >
                            Show all
                        </button>
                    )}
                    <button
                        type="button"
                        className={primaryClass}
                        onClick={next}
                    >
                        {!open ? "Turn over" : last ? done : "Next card"}
                    </button>
                </div>
            </div>
        </dialog>
    );
};
