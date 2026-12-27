/** What a curse shows on every phone: a pop-up once, then a line on top. */
import { useStore } from "@nanostores/react";
import { Ban, ChevronRight, Sparkles, X } from "lucide-react";
import { useState } from "react";

import { actionClass, primaryClass } from "@/components/hider/styles";
import { Pictures } from "@/components/photo/Pictures";
import { Sheet } from "@/components/share/parts";
import {
    addProof,
    canBeDone,
    CURSE_LIST,
    extend,
    fail,
    lift,
    markDone,
    notYet,
    onlyUnblocks,
    openCurses,
    openedCurse,
    popups,
} from "@/lib/game/curses";
import { gameClock, gameNow, second } from "@/lib/game/ledger";
import {
    type Curse,
    endOf,
    formatClock,
    isActive,
    isPaused,
} from "@/lib/game/model";
import { hider } from "@/lib/hider";
import { cn } from "@/lib/utils";

import { ProofPicker } from "./ProofPicker";
import { RulesIcon } from "./RulesIcon";

/** Those still to be followed; none once the round is over. */
const useActive = () => {
    const all = useStore(openCurses);
    const clock = useStore(gameClock);
    const now = useStore(second) || gameNow();
    const pauses = clock?.pauses;
    const list =
        clock?.foundAt != null
            ? []
            : all.filter((c) => isActive(c, now, pauses));
    return { list, now };
};

const Numbered = ({ curse }: { curse: Curse }) =>
    curse.number ? (
        <span className="mr-1.5 whitespace-nowrap rounded border border-current px-1 text-[13px]">
            No. {curse.number}
        </span>
    ) : null;

const timeText = (curse: Curse, now: number) => {
    if (curse.until === null) return "Until lifted";
    const clock = gameClock.get();
    return isPaused(clock)
        ? "Paused"
        : formatClock(endOf(curse, clock?.pauses) - now);
};

const Icon = ({
    blocks,
    className,
}: {
    blocks: boolean;
    className: string;
}) => {
    const Shape = blocks ? Ban : Sparkles;
    return <Shape aria-hidden className={cn("shrink-0", className)} />;
};

const small = "px-2 text-[13px] shrink-0";

const Answer = ({ curse }: { curse: Curse }) => (
    <>
        <button
            type="button"
            className={cn(primaryClass, small)}
            onClick={() => lift(curse.id)}
        >
            {onlyUnblocks(curse) ? "Unblock" : "Lift"}
        </button>
        <button
            type="button"
            className={cn(actionClass, small)}
            onClick={() => notYet(curse.id)}
        >
            Not yet
        </button>
    </>
);

export const CurseBanner = () => {
    const { list, now } = useActive();
    const hiding = useStore(hider).enabled;
    if (list.length === 0) return null;

    const done = hiding ? list.find((c) => c.doneAt) : undefined;
    const one = done ?? (list.length === 1 ? list[0] : undefined);
    const blocks = one ? one.blocks : list.some((c) => c.blocks);

    return (
        <div
            className={cn(
                "relative z-[1040] shrink-0 border-b bg-card text-card-foreground",
                blocks ? "border-b-2 border-primary" : "border-border",
            )}
        >
            <div className="mx-auto flex w-full max-w-2xl items-center gap-2 px-3">
                <button
                    type="button"
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    onClick={() => openedCurse.set(one?.id ?? CURSE_LIST)}
                >
                    <Icon blocks={blocks} className="size-5" />
                    <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">
                        {one && <Numbered curse={one} />}
                        {one ? one.name : `${list.length} curses`}
                        {blocks && (
                            <span className="sr-only">, no questions</span>
                        )}
                    </span>
                    <span className="shrink-0 text-[15px] tabular-nums">
                        {done
                            ? "Done?"
                            : one
                              ? timeText(one, now)
                              : blocks && "No questions"}
                    </span>
                    {!done && <ChevronRight aria-hidden className="size-4" />}
                </button>
                {done && <Answer curse={done} />}
                {done && list.length > 1 && (
                    <button
                        type="button"
                        aria-label={`All ${list.length} curses`}
                        className={cn(actionClass, small, "min-w-11")}
                        onClick={() => openedCurse.set(CURSE_LIST)}
                    >
                        +{list.length - 1}
                    </button>
                )}
            </div>
        </div>
    );
};

const Head = ({
    curse,
    title,
    onClose,
}: {
    curse?: Curse;
    title: string;
    onClose: () => void;
}) => (
    <div className="flex items-center gap-1">
        <h2 className="min-w-0 flex-1 break-words text-2xl font-bold">
            {curse && <Numbered curse={curse} />}
            {title}
        </h2>
        <RulesIcon section="curses" />
        <button
            type="button"
            aria-label="Close"
            className="-my-2 -mr-2 flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={onClose}
        >
            <X aria-hidden className="size-5" />
        </button>
    </div>
);

const Details = ({
    curse,
    now,
    hiding,
    onClose,
}: {
    curse: Curse;
    now: number;
    hiding: boolean;
    onClose: () => void;
}) => {
    const [sure, setSure] = useState(false);
    const done = canBeDone(curse);
    return (
        <Sheet label={`Curse: ${curse.name}`} onDismiss={onClose}>
            <Head curse={curse} title={curse.name} onClose={onClose} />
            {curse.task && <p className="text-[17px]">{curse.task}</p>}
            {curse.photo ? (
                <Pictures photos={[curse.photo]} />
            ) : (
                curse.id !== "hold" &&
                (hiding ? (
                    <ProofPicker
                        onPhoto={(photo) => photo && addProof(curse.id, photo)}
                    />
                ) : (
                    <p className="text-[13px] text-muted-foreground">
                        No photo of the card
                    </p>
                ))
            )}
            <div className="flex items-center justify-between gap-3">
                <p
                    className={cn(
                        "flex items-center gap-2 rounded-md border px-2 py-1 text-[15px] font-semibold",
                        curse.blocks ? "border-primary" : "border-border",
                    )}
                >
                    <Icon blocks={curse.blocks} className="size-5" />
                    {curse.blocks ? "No questions" : "Questions allowed"}
                </p>
                <p className="text-2xl font-bold tabular-nums">
                    {timeText(curse, now)}
                </p>
            </div>
            {hiding ? (
                <div className="flex gap-2 [&>button]:flex-1">
                    {curse.until !== null && curse.id !== "hold" && (
                        <>
                            <button
                                type="button"
                                className={actionClass}
                                aria-label="5 minutes shorter"
                                onClick={() => extend(curse.id, -5)}
                            >
                                -5 min
                            </button>
                            <button
                                type="button"
                                className={actionClass}
                                aria-label="5 minutes longer"
                                onClick={() => extend(curse.id, 5)}
                            >
                                +5 min
                            </button>
                        </>
                    )}
                    {curse.doneAt ? (
                        <Answer curse={curse} />
                    ) : (
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={() => lift(curse.id)}
                        >
                            {onlyUnblocks(curse) ? "Unblock" : "Lift"}
                        </button>
                    )}
                </div>
            ) : (
                (done || !!curse.failMinutes) && (
                    <div className="flex gap-2 [&>button]:flex-1">
                        {done && (
                            <button
                                type="button"
                                className={primaryClass}
                                disabled={!!curse.doneAt}
                                onClick={() => markDone(curse.id)}
                            >
                                {curse.doneAt ? "Sent" : "We are done"}
                            </button>
                        )}
                        {!!curse.failMinutes && (
                            <button
                                type="button"
                                className={actionClass}
                                onClick={() => {
                                    if (!sure) return setSure(true);
                                    fail(curse.id, "seekers");
                                    setSure(false);
                                }}
                            >
                                {sure
                                    ? `Sure? +${curse.failMinutes} min`
                                    : "We failed"}
                            </button>
                        )}
                    </div>
                )
            )}
        </Sheet>
    );
};

export const CursePopup = () => {
    const { list, now } = useActive();
    const hiding = useStore(hider).enabled;
    const arrived = useStore(popups);
    const opened = useStore(openedCurse);

    const fresh = hiding ? undefined : list.find((c) => arrived.includes(c.id));
    const shown = fresh ?? list.find((c) => c.id === opened);
    const close = () => {
        if (fresh) popups.set(popups.get().filter((id) => id !== fresh.id));
        openedCurse.set(null);
    };
    if (shown) {
        return (
            <Details
                key={shown.id}
                curse={shown}
                now={now}
                hiding={hiding}
                onClose={close}
            />
        );
    }
    if (opened !== CURSE_LIST || list.length === 0) return null;
    return (
        <Sheet label="Curses" onDismiss={close}>
            <Head title="Curses" onClose={close} />
            <ul className="flex flex-col divide-y divide-border">
                {list.map((curse) => (
                    <li key={curse.id}>
                        <button
                            type="button"
                            className="flex min-h-12 w-full items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                            onClick={() => openedCurse.set(curse.id)}
                        >
                            <Icon blocks={curse.blocks} className="size-5" />
                            <span className="min-w-0 flex-1 truncate font-semibold">
                                <Numbered curse={curse} />
                                {curse.name}
                            </span>
                            <span className="shrink-0 text-[15px] tabular-nums">
                                {curse.doneAt ? "Done?" : timeText(curse, now)}
                            </span>
                            <ChevronRight aria-hidden className="size-4" />
                        </button>
                    </li>
                ))}
            </ul>
        </Sheet>
    );
};
