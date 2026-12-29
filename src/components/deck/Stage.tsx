/** One card held up large, and a curse on its way to the seekers. */
import { useStore } from "@nanostores/react";
import { Skull } from "lucide-react";
import { atom } from "nanostores";
import {
    type CSSProperties,
    type ReactNode,
    useEffect,
    useLayoutEffect,
    useRef,
} from "react";

import type { CardKind } from "@/lib/game/hiderDeck";

import { CurseStar, isCalm, tornEdges, tornLabel } from "./CurseStar";
import { CardBack, GameCard } from "./GameCard";

const useModal = () => {
    const ref = useRef<HTMLDialogElement>(null);
    useLayoutEffect(() => {
        const dialog = ref.current!;
        dialog.showModal();
        dialog.focus();
        return () => dialog.close();
    }, []);
    return ref;
};

/** The card grows from where it lay; `children` are what can be done. */
export const HeldCard = ({
    kind,
    from,
    onClose,
    children,
}: {
    kind: CardKind;
    from?: DOMRect;
    onClose: () => void;
    children: ReactNode;
}) => {
    const ref = useModal();
    const card = useRef<HTMLDivElement>(null);
    const curse = kind.type === "curse";
    useLayoutEffect(() => {
        const el = card.current!;
        const to = el.getBoundingClientRect();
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
            { duration: 320, easing: "cubic-bezier(0.2, 1.1, 0.3, 1)" },
        );
    }, []);
    return (
        <dialog
            ref={ref}
            tabIndex={-1}
            aria-label={kind.name}
            onCancel={(event) => {
                event.preventDefault();
                onClose();
            }}
            onClick={(event) => {
                if (!(event.target as Element).closest("[data-keep]")) {
                    onClose();
                }
            }}
            className="m-0 h-[100dvh] max-h-none w-screen max-w-none overflow-hidden bg-transparent p-0 text-white outline-none backdrop:bg-black/75"
        >
            {curse && <CurseStar />}
            <div className="relative flex h-full flex-col items-center justify-center gap-5 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-[calc(env(safe-area-inset-top)+1rem)]">
                <div
                    ref={card}
                    data-keep
                    // Also low screens show all of the card and the buttons
                    className={`w-[min(78vw,19rem,46dvh)] shrink-0 ${curse ? "jl-torn" : ""}`}
                    style={curse ? tornEdges : undefined}
                >
                    <GameCard kind={kind} full />
                </div>
                <div
                    data-keep
                    className="flex w-full max-w-sm shrink-0 flex-col gap-3 text-center text-[15px]"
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
        const timer = setTimeout(end, (SHOWN + (isCalm() ? 0 : 0.6)) * 1000);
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
                    className="jl-label jl-card-name text-[22px]"
                    style={tornLabel}
                >
                    {waits ? "Waits for the answer" : "They are cursed"}
                    <Skull aria-hidden className="size-7 shrink-0" />
                </p>
            </div>
        </dialog>
    );
};

export const CurseCast = () => {
    const now = useStore(casting);
    return now && <Cast key={now.kind.id} {...now} />;
};
