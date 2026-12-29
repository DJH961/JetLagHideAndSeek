/** The hand held up large, and a curse on its way to the seekers. */
import { useStore } from "@nanostores/react";
import { ChevronLeft, ChevronRight, Skull } from "lucide-react";
import { atom } from "nanostores";
import {
    type CSSProperties,
    type ReactNode,
    useEffect,
    useLayoutEffect,
    useRef,
} from "react";

import type { CardKind } from "@/lib/game/hiderDeck";
import { cn } from "@/lib/utils";

import { CurseStar, tornEdges, tornLabel } from "./CurseStar";
import { CardBack, GameCard } from "./GameCard";
import { isCalm } from "./motion";

export const useModal = () => {
    const ref = useRef<HTMLDialogElement>(null);
    useLayoutEffect(() => {
        const dialog = ref.current!;
        dialog.showModal();
        dialog.focus();
        return () => dialog.close();
    }, []);
    return ref;
};

const stepClass =
    "flex size-11 items-center justify-center rounded-md hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30";

/**
 * One card large and the next ones beside it, to flick through. It grows from
 * where it lay; `children` are what can be done with the one in the middle.
 */
export const HeldCards = ({
    kinds,
    at,
    from,
    onAt,
    onClose,
    children,
}: {
    kinds: CardKind[];
    at: number;
    from?: DOMRect;
    onAt: (at: number) => void;
    onClose: () => void;
    children: ReactNode;
}) => {
    const ref = useModal();
    const row = useRef<HTMLDivElement>(null);
    /** Where the row is on its way to, for quick taps in a row. */
    const goal = useRef(at);

    const go = (to: number, smooth = true) => {
        const el = row.current?.children[to] as HTMLElement | undefined;
        if (!el) return;
        goal.current = to;
        row.current!.scrollTo({
            left:
                el.offsetLeft +
                el.offsetWidth / 2 -
                row.current!.clientWidth / 2,
            behavior: smooth && !isCalm() ? "smooth" : "instant",
        });
    };
    useLayoutEffect(() => {
        go(at, false);
        const el = row.current!;
        const to = el.children[at].getBoundingClientRect();
        if (!from || !to.width || isCalm()) return;
        const x = from.x + from.width / 2 - (to.x + to.width / 2);
        const y = from.y + from.height / 2 - (to.y + to.height / 2);
        el.animate?.(
            [
                {
                    transform: `translate(${x}px, ${y}px) scale(${from.width / to.width})`,
                },
                { transform: "none" },
            ],
            { duration: 200, easing: "cubic-bezier(0.2, 0.9, 0.3, 1)" },
        );
    }, []);

    const onScroll = () => {
        const el = row.current!;
        const middle = el.scrollLeft + el.clientWidth / 2;
        const far = [...el.children].map((c) =>
            Math.abs(
                (c as HTMLElement).offsetLeft +
                    (c as HTMLElement).offsetWidth / 2 -
                    middle,
            ),
        );
        const near = far.indexOf(Math.min(...far));
        if (near === goal.current || far[near] < 2) goal.current = near;
        if (near !== at) onAt(near);
    };

    return (
        <dialog
            ref={ref}
            tabIndex={-1}
            aria-label={kinds[at].name}
            onCancel={(event) => {
                event.preventDefault();
                onClose();
            }}
            onKeyDown={(event) => {
                const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
                if (!by) return;
                event.preventDefault();
                go(goal.current + by);
            }}
            onClick={(event) => {
                if (!(event.target as Element).closest("[data-keep]")) {
                    onClose();
                }
            }}
            className="m-0 h-[100dvh] max-h-none w-screen max-w-none overflow-hidden bg-transparent p-0 text-white outline-none backdrop:bg-black/75"
        >
            <div className="flex h-full flex-col justify-center gap-3 overflow-y-auto overflow-x-hidden pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-[calc(env(safe-area-inset-top)+1rem)]">
                <div
                    ref={row}
                    onScroll={onScroll}
                    className="jl-hand relative flex shrink-0 snap-x snap-mandatory gap-4 overflow-x-auto py-4"
                >
                    {kinds.map((kind, i) => (
                        <div
                            // The same card can be there twice, in one order
                            key={i}
                            data-keep
                            aria-hidden={i !== at}
                            onClick={() => i !== at && go(i)}
                            className={cn(
                                "w-[var(--held)] shrink-0 snap-center",
                                kind.type === "curse" && "jl-torn",
                            )}
                            style={
                                kind.type === "curse" ? tornEdges : undefined
                            }
                        >
                            <GameCard kind={kind} full />
                        </div>
                    ))}
                </div>
                {kinds.length > 1 && (
                    <div
                        data-keep
                        className="mx-auto flex shrink-0 items-center gap-4"
                    >
                        <button
                            type="button"
                            aria-label="Card before"
                            disabled={at === 0}
                            onClick={() => go(goal.current - 1)}
                            className={stepClass}
                        >
                            <ChevronLeft aria-hidden className="size-7" />
                        </button>
                        <span className="min-w-16 text-center text-[15px] font-semibold tabular-nums">
                            {at + 1} of {kinds.length}
                        </span>
                        <button
                            type="button"
                            aria-label="Next card"
                            disabled={at === kinds.length - 1}
                            onClick={() => go(goal.current + 1)}
                            className={stepClass}
                        >
                            <ChevronRight aria-hidden className="size-7" />
                        </button>
                    </div>
                )}
                <div
                    data-keep
                    className="mx-auto flex w-full max-w-sm shrink-0 flex-col gap-3 px-4 text-center text-[15px]"
                >
                    {children}
                </div>
            </div>
        </dialog>
    );
};

/** What is being cast; null when nothing is. */
export const casting = atom<{ kind: CardKind; waits: boolean } | null>(null);

/** Seconds until it leaves: it comes in for one and a half of them. */
const SHOWN = 3.2;

const Cast = ({ kind, waits }: { kind: CardKind; waits: boolean }) => {
    const ref = useModal();
    const end = () => casting.set(null);
    useEffect(() => {
        const timer = setTimeout(end, (SHOWN + 0.6) * 1000);
        return () => clearTimeout(timer);
    }, []);
    return (
        <dialog
            ref={ref}
            tabIndex={-1}
            aria-label={kind.name}
            onCancel={(event) => {
                event.preventDefault();
                end();
            }}
            onClick={end}
            className="m-0 h-[100dvh] max-h-none w-screen max-w-none overflow-hidden bg-transparent p-0 outline-none backdrop:bg-transparent"
        >
            <div
                className="jl-cast"
                style={{ "--off": `${SHOWN}s` } as CSSProperties}
            >
                <CurseStar off={SHOWN} />
                <div className="jl-tumble w-[min(72vw,20rem,50dvh)]">
                    <div className="jl-torn" style={tornEdges}>
                        <GameCard kind={kind} full />
                    </div>
                    <CardBack />
                </div>
                <p
                    role="status"
                    className="jl-shout jl-card-name text-[22px]"
                    style={tornLabel}
                >
                    {waits ? "Waits for the answer" : "They are cursed"}
                    <Skull aria-hidden className="size-7 shrink-0" />
                </p>
            </div>
        </dialog>
    );
};

/** Without animations `SendOff` says it instead. */
export const CurseCast = () => {
    const now = useStore(casting);
    return now && !isCalm() && <Cast key={now.kind.id} {...now} />;
};
