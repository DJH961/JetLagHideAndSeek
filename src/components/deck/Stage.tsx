/** The hand held up large, and a curse on its way to the seekers. */
import { useStore } from "@nanostores/react";
import { atom } from "nanostores";
import {
    type ComponentProps,
    type CSSProperties,
    type KeyboardEvent,
    type ReactNode,
    useEffect,
    useLayoutEffect,
    useRef,
} from "react";

import { RulesIcon } from "@/components/curses/RulesIcon";
import { ArrowLeft, Skull } from "@/components/icons";
import type { CardKind } from "@/lib/game/hiderDeck";
import { cn } from "@/lib/utils";

import { CardTile, HandTray } from "./CardTile";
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

/**
 * In small steps until all is in sight, see `data-fit` in deck.css: smaller
 * type, the hand as a line, smaller cards, and only then a text which is cut.
 */
const STEPS = 5;
const fitIn = (dialog: HTMLElement, box: HTMLElement) => {
    for (let step = 0; step <= STEPS; step++) {
        dialog.dataset.fit = String(step);
        if (box.scrollHeight <= box.clientHeight) break;
    }
    for (const told of box.querySelectorAll<HTMLElement>(".jl-read")) {
        told.removeAttribute("data-cut");
        const card = told.querySelector<HTMLElement>(".jl-wide")!;
        told.toggleAttribute(
            "data-cut",
            card.scrollHeight > card.clientHeight + 1,
        );
    }
};

/** A page over the whole screen, as the pages of a panel look. */
export const CardPage = ({
    label,
    title,
    back,
    fits = false,
    onClose,
    onKeyDown,
    children,
    foot,
}: {
    label: string;
    title: ReactNode;
    /** An arrow back; without, it is closed with a button of its own. */
    back?: boolean;
    /** What is on it gets smaller until nothing has to scroll. */
    fits?: boolean;
    onClose: () => void;
    onKeyDown?: (event: KeyboardEvent) => void;
    children: ReactNode;
    /** Stays below what scrolls. */
    foot: ReactNode;
}) => {
    const ref = useModal();
    const box = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        if (!fits) return;
        const fit = () => fitIn(ref.current!, box.current!);
        fit();
        // Also when a card is loaded, or the type of the phone changes
        const watch = new ResizeObserver(fit);
        watch.observe(box.current!);
        for (const el of box.current!.querySelectorAll(
            ".jl-page, .jl-wide-in",
        )) {
            watch.observe(el);
        }
        return () => watch.disconnect();
    }, [fits]);
    return (
        <dialog
            ref={ref}
            tabIndex={-1}
            aria-label={label}
            onCancel={(event) => {
                if (event.target !== ref.current) return;
                event.preventDefault();
                onClose();
            }}
            onKeyDown={onKeyDown}
            className="m-0 h-[100dvh] max-h-none w-screen max-w-none overflow-hidden bg-background p-0 text-foreground outline-none"
        >
            <div className="flex h-full flex-col pb-[env(safe-area-inset-bottom)]">
                <header className="shrink-0 border-b bg-card pt-[env(safe-area-inset-top)]">
                    <div className="flex min-h-11 items-center gap-1 pl-4 pr-1">
                        {back && (
                            <button
                                type="button"
                                aria-label="Back"
                                onClick={onClose}
                                className="-ml-3 flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                <ArrowLeft aria-hidden className="size-5" />
                            </button>
                        )}
                        <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold tabular-nums">
                            {title}
                        </h2>
                        <RulesIcon section="cards" />
                    </div>
                </header>
                <div
                    ref={box}
                    className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden"
                >
                    {children}
                </div>
                <div className="mx-auto flex w-full max-w-md shrink-0 flex-col gap-2 pb-2">
                    {foot}
                </div>
            </div>
        </dialog>
    );
};

/**
 * The hand on a page of its own: one card large and the next ones beside it, to
 * flick through or to tap in the row below. It grows from where it lay;
 * `children` are what can be done with the one in the middle.
 */
export const HeldCards = ({
    title,
    hand,
    kinds,
    at,
    from,
    of,
    tile,
    onAt,
    onClose,
    children,
}: {
    title: ReactNode;
    /** The row below; absent for a single card. */
    hand?: string[];
    kinds: CardKind[];
    at: number;
    from?: DOMRect;
    /** The tray of the row, where cards are chosen. */
    of?: ComponentProps<typeof HandTray>["of"];
    /** What the cards of the row say then. */
    tile?: (card: string) => Partial<ComponentProps<typeof CardTile>>;
    onAt: (at: number) => void;
    onClose: () => void;
    children: ReactNode;
}) => {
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
        <CardPage
            label={kinds[at].name}
            title={title}
            back
            onClose={onClose}
            onKeyDown={(event) => {
                const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
                if (!by) return;
                event.preventDefault();
                go(goal.current + by);
            }}
            foot={
                <>
                    {hand && (
                        <HandTray count={hand.length} of={of} only={!!tile}>
                            {hand.map((card, i) => (
                                <CardTile
                                    key={card}
                                    card={card}
                                    mini
                                    {...tile?.(card)}
                                    up={i === at}
                                    onTap={() => go(i)}
                                />
                            ))}
                        </HandTray>
                    )}
                    {children}
                </>
            }
        >
            <div
                ref={row}
                onScroll={onScroll}
                className="jl-hand relative my-auto flex shrink-0 snap-x snap-mandatory gap-4 overflow-x-auto py-4"
            >
                {kinds.map((kind, i) => (
                    <div
                        // The same card can be there twice, in one order
                        key={i}
                        aria-hidden={i !== at}
                        onClick={() => i !== at && go(i)}
                        className={cn(
                            "w-[var(--held)] shrink-0 snap-center",
                            kind.type === "curse" && "jl-torn",
                        )}
                        style={kind.type === "curse" ? tornEdges : undefined}
                    >
                        <GameCard kind={kind} full />
                    </div>
                ))}
            </div>
        </CardPage>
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
