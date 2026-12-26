import { useStore } from "@nanostores/react";
import {
    ChevronDown,
    ChevronUp,
    Eye,
    EyeOff,
    Lock,
    LockOpen,
    Trash2,
} from "lucide-react";
import { atom } from "nanostores";
import { useEffect, useRef, useState } from "react";

import { HiderAnswerBox } from "@/components/HiderAnswerBox";
import { formatCoordinates } from "@/components/LatLngPicker";
import { PatternFill } from "@/components/PatternFill";
import { SendQuestionButton } from "@/components/SendQuestionButton";
import { BandDrawing, TypeIcon } from "@/components/TypeIcon";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
    colorblindMode,
    focusedQuestion,
    panel,
    showQuestion,
} from "@/lib/appearance";
import { questions, triggerLocalRefresh } from "@/lib/context";
import { hider } from "@/lib/hider";
import {
    cancelQuestion,
    questionStatus,
    retryQuestion,
} from "@/lib/questionStatus";
import {
    type PinColor,
    pinStyle,
    QUESTION_LABELS,
    questionNumber,
} from "@/lib/questionStyle";
import { cn } from "@/lib/utils";
import type { Question } from "@/maps/schema";

import { BUTTON } from "./shared";

/** The one expanded card; undefined until chosen, which means the newest. */
const openCard = atom<number | null | undefined>(undefined);

const FOOTER_BUTTON =
    "inline-flex min-h-10 items-center justify-center gap-1 rounded-md text-xs text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:font-semibold aria-pressed:text-foreground";

/** Makes the shared send button look like the other footer buttons. */
const SEND_LIKE_FOOTER =
    "flex [&>button]:h-auto [&>button]:min-h-10 [&>button]:w-full [&>button]:gap-1 [&>button]:px-1 [&>button]:text-xs [&>button]:font-normal [&>button]:text-muted-foreground";

/** The question's number as in its pin, on a white disc. */
const Disc = ({ number, color }: { number: number; color?: PinColor }) => {
    const colorblind = useStore(colorblindMode);
    const style = color ? pinStyle(color, colorblind) : null;
    return (
        <span
            className="relative inline-flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-input"
            style={{ backgroundColor: style?.fill }}
        >
            {style && (
                <PatternFill
                    pattern={style.pattern}
                    ink={style.ink}
                    opacity={0.8}
                />
            )}
            <span className="relative inline-flex size-7 items-center justify-center rounded-full bg-white text-[15px] font-semibold tabular-nums text-black">
                {number || ""}
            </span>
        </span>
    );
};

/** A part of the question which can be changed by tapping it. */
export interface Picker {
    label: string;
    /** Call `close` when done. */
    content: (close: () => void) => React.ReactNode;
}

export const QuestionCard = ({
    children,
    questionKey,
    type,
    color,
    pickers,
    sub,
    pin,
    location,
    answer,
    className,
    locked,
    hidden,
    setLocked,
    setHidden,
}: {
    children: React.ReactNode;
    questionKey: number;
    type: Question["id"];
    /** Colour of the band; none for the two-pin thermometer. */
    color?: PinColor;
    /** What is asked, in the order read. */
    pickers: Picker[];
    sub?: string;
    /** Shown as coordinates under the title. */
    pin?: { lat: number; lng: number };
    /** Location controls, inside the band. */
    location: React.ReactNode;
    answer: string | null;
    className?: string;
    locked: boolean;
    hidden: boolean;
    setLocked: (locked: boolean) => void;
    setHidden: (hidden: boolean) => void;
}) => {
    useStore(triggerLocalRefresh);
    const $questions = useStore(questions);
    const $hider = useStore(hider);
    const colorblind = useStore(colorblindMode);
    const status = useStore(questionStatus)[questionKey];
    const $openCard = useStore(openCard);
    const [picking, setPicking] = useState<number | null>(null);
    const [highlighted, setHighlighted] = useState(false);
    const [closedAlone, setClosedAlone] = useState(false);
    const root = useRef<HTMLElement>(null);

    const number = questionNumber($questions, questionKey);
    const style = color ? pinStyle(color, colorblind) : null;
    // Cards outside the list, as in the tutorial, open and close on their own
    const collapsed = number
        ? ($openCard === undefined ? $questions.at(-1)?.key : $openCard) !==
          questionKey
        : closedAlone;

    const scrollHere = () =>
        requestAnimationFrame(() => {
            const still = window.matchMedia(
                "(prefers-reduced-motion: reduce)",
            ).matches;
            root.current?.scrollIntoView({
                block: "start",
                behavior: still ? "auto" : "smooth",
            });
        });
    const toggle = (close: boolean) => {
        setPicking(null);
        if (!number) return setClosedAlone(close);
        openCard.set(close ? null : questionKey);
        // Closing the card above moves this one
        if (!close) scrollHere();
    };

    // Set by tapping a pin on the map (or just after adding the question)
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout>;
        let later: ReturnType<typeof setTimeout>;
        const react = (key: number | null) => {
            if (key !== questionKey) return;
            // `showQuestion` sets the panel right after the question
            later = setTimeout(() => {
                if (panel.get() === "map") return;
                openCard.set(questionKey);
                setHighlighted(true);
                clearTimeout(timer);
                timer = setTimeout(() => setHighlighted(false), 1600);
                scrollHere();
            });
        };
        react(focusedQuestion.get());
        const unlisten = focusedQuestion.listen(react);
        return () => {
            unlisten();
            clearTimeout(timer);
            clearTimeout(later);
        };
    }, [questionKey]);

    const title = QUESTION_LABELS[type];
    const frame = cn(
        "relative mx-2 scroll-mt-2 overflow-hidden rounded-md border border-border bg-card text-left text-foreground",
        highlighted && "ring-2 ring-ring",
        className,
    );
    const band = style
        ? { backgroundColor: style.fill, color: style.ink }
        : undefined;
    const showOnMap = () => showQuestion(questionKey, "map");
    const flags = [hidden && "Hidden", locked && "Locked"].filter(Boolean);
    const line = pickers.map((x) => x.label).join(" ");
    const open = picking === null ? undefined : pickers[picking];

    if (collapsed) {
        return (
            <section ref={root} className={cn(frame, "my-1")}>
                <div className="flex items-stretch">
                    <button
                        type="button"
                        onClick={showOnMap}
                        aria-label={`Show question ${number} on the map`}
                        className="flex min-h-12 items-center px-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                        <Disc number={number} color={color} />
                    </button>
                    <button
                        type="button"
                        aria-expanded={false}
                        onClick={() => toggle(false)}
                        className="flex min-h-12 min-w-0 flex-1 items-center gap-2 pr-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                        <TypeIcon type={type} className="size-5" />
                        <span className="min-w-0 flex-1 break-words">
                            <span className="block text-[13px] font-semibold">
                                {title}: {line}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                                {[
                                    answer ?? "Not answered",
                                    colorblind && style && `${style.name} pin`,
                                    ...flags,
                                ]
                                    .filter(Boolean)
                                    .join(" · ")}
                            </span>
                        </span>
                        <ChevronDown aria-hidden className="size-5 shrink-0" />
                    </button>
                </div>
            </section>
        );
    }

    return (
        <section ref={root} className={cn(frame, "my-3")}>
            <div className="relative pb-1" style={band}>
                {style && (
                    <PatternFill pattern={style.pattern} ink={style.ink} />
                )}
                {type === "measuring" && <BandDrawing type={type} />}
                <div
                    className={cn(
                        "relative flex items-center gap-1.5 px-1.5 pt-1",
                        type === "measuring" && "pt-2",
                    )}
                >
                    <button
                        type="button"
                        onClick={showOnMap}
                        aria-label={`Show question ${number} on the map`}
                        className="flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
                    >
                        <Disc number={number} color={color} />
                    </button>
                    <TypeIcon type={type} className="size-8" />
                    <div className="min-w-0 flex-1">
                        <h2 className="break-words text-[17px] font-semibold leading-tight">
                            {title}
                        </h2>
                        <p className="text-xs tabular-nums">
                            {[
                                sub,
                                pin && formatCoordinates(pin.lat, pin.lng),
                                colorblind && style && `${style.name} pin`,
                                ...flags,
                                answer === null && "Not answered yet",
                            ]
                                .filter(Boolean)
                                .join(" · ")}
                        </p>
                    </div>
                    {type !== "measuring" && <BandDrawing type={type} />}
                    <button
                        type="button"
                        aria-expanded
                        aria-label={`Collapse question ${number}`}
                        onClick={() => toggle(true)}
                        className="flex size-10 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
                    >
                        <ChevronUp aria-hidden className="size-5" />
                    </button>
                </div>
                <div className="relative flex flex-wrap gap-x-4 px-2">
                    {pickers.map((picker, i) => (
                        <button
                            key={i}
                            type="button"
                            disabled={locked}
                            aria-expanded={picking === i}
                            onClick={() => setPicking(picking === i ? null : i)}
                            className="flex min-h-10 min-w-0 items-center gap-1 rounded-md text-left text-[15px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current disabled:cursor-not-allowed"
                        >
                            <span className="min-w-0 break-words">
                                {picker.label}
                            </span>
                            {picking === i ? (
                                <ChevronUp
                                    aria-hidden
                                    className="size-4 shrink-0"
                                />
                            ) : (
                                <ChevronDown
                                    aria-hidden
                                    className="size-4 shrink-0"
                                />
                            )}
                        </button>
                    ))}
                </div>
                {open && !locked && (
                    <div className="relative mb-1 border-y border-border bg-background p-2">
                        {open.content(() => setPicking(null))}
                    </div>
                )}
                <div className="relative">{location}</div>
            </div>

            {status && (
                <div
                    className="flex flex-wrap items-center gap-2 px-2 pt-2 text-[13px]"
                    role="status"
                >
                    {status.state === "loading" && (
                        <span
                            aria-hidden
                            className="size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
                        />
                    )}
                    <span
                        className={cn(
                            "min-w-0 flex-1 break-words",
                            status.state === "error" && "text-destructive",
                        )}
                    >
                        {status.state === "loading"
                            ? "Loading…"
                            : status.state === "error"
                              ? `${status.message} (not applied to the map)`
                              : "Cancelled (not applied to the map)"}
                    </span>
                    <button
                        type="button"
                        className={BUTTON}
                        onClick={() =>
                            status.state === "loading"
                                ? cancelQuestion(questionKey)
                                : retryQuestion(questionKey)
                        }
                    >
                        {status.state === "loading" ? "Cancel" : "Retry"}
                    </button>
                </div>
            )}

            <div className="flex flex-col gap-4 px-2 pb-2 pt-3">
                {$hider.enabled && number > 0 && (
                    <HiderAnswerBox questionKey={questionKey} />
                )}
                {children}
            </div>

            <div className="grid grid-cols-4 gap-1 px-2 pb-1 pt-2">
                <div className={SEND_LIKE_FOOTER}>
                    <SendQuestionButton questionKey={questionKey} />
                </div>
                <button
                    type="button"
                    aria-pressed={locked}
                    className={FOOTER_BUTTON}
                    onClick={() => setLocked(!locked)}
                >
                    {locked ? (
                        <Lock aria-hidden className="size-4" />
                    ) : (
                        <LockOpen aria-hidden className="size-4" />
                    )}
                    {locked ? "Locked" : "Lock"}
                </button>
                <button
                    type="button"
                    aria-pressed={hidden}
                    className={FOOTER_BUTTON}
                    onClick={() => setHidden(!hidden)}
                >
                    {hidden ? (
                        <EyeOff aria-hidden className="size-4" />
                    ) : (
                        <Eye aria-hidden className="size-4" />
                    )}
                    {hidden ? "Hidden" : "Hide"}
                </button>
                <AlertDialog>
                    <AlertDialogTrigger asChild>
                        <button type="button" className={FOOTER_BUTTON}>
                            <Trash2 aria-hidden className="size-4" />
                            Delete
                        </button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>
                                Delete question {number || ""}?
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                                This cannot be undone.
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                                onClick={() => questions.set([])}
                            >
                                Delete all questions
                            </AlertDialogAction>
                            <AlertDialogAction
                                className="mb-2 sm:mb-0"
                                onClick={() =>
                                    questions.set(
                                        questions
                                            .get()
                                            .filter(
                                                (q) => q.key !== questionKey,
                                            ),
                                    )
                                }
                            >
                                Delete question
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            </div>
        </section>
    );
};
