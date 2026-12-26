import { useStore } from "@nanostores/react";
import {
    Braces,
    Check,
    ChevronDown,
    ChevronUp,
    Eye,
    EyeOff,
    Lock,
    LockOpen,
    Trash2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { HiderAnswerBox } from "@/components/HiderAnswerBox";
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

import { BUTTON, BUTTON_SELECTED } from "./shared";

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

const useQuestionCopy = (questionKey: number) => {
    const [state, setState] = useState<"idle" | "copied" | string>("idle");
    const copy = async () => {
        const text = JSON.stringify(
            questions.get().find((q) => q.key === questionKey),
            null,
            4,
        );
        try {
            await navigator.clipboard.writeText(text);
            setState("copied");
            setTimeout(() => setState("idle"), 2000);
        } catch {
            setState(text); // Shown to copy by hand
        }
    };
    return { state, copy, close: () => setState("idle") };
};

export const QuestionCard = ({
    children,
    questionKey,
    type,
    color,
    line,
    picker,
    sub,
    location,
    answer,
    className,
    collapsed,
    locked,
    hidden,
    setLocked,
    setHidden,
    setCollapsed,
}: {
    children: React.ReactNode;
    questionKey: number;
    type: Question["id"];
    /** Colour of the band; none for the two-pin thermometer. */
    color?: PinColor;
    /** What is asked. */
    line: string;
    /** Makes the line a button which opens this; call `close` when done. */
    picker?: (close: () => void) => React.ReactNode;
    sub?: string;
    /** Location controls, inside the band. */
    location: React.ReactNode;
    answer: string | null;
    className?: string;
    collapsed?: boolean;
    locked: boolean;
    hidden: boolean;
    setLocked: (locked: boolean) => void;
    setHidden: (hidden: boolean) => void;
    setCollapsed: (collapsed: boolean) => void;
}) => {
    useStore(triggerLocalRefresh);
    const $questions = useStore(questions);
    const $hider = useStore(hider);
    const colorblind = useStore(colorblindMode);
    const status = useStore(questionStatus)[questionKey];
    const [, rerender] = useState(0);
    const [picking, setPicking] = useState(false);
    const [highlighted, setHighlighted] = useState(false);
    const root = useRef<HTMLElement>(null);
    const copy = useQuestionCopy(questionKey);

    const number = questionNumber($questions, questionKey);
    const style = color ? pinStyle(color, colorblind) : null;
    const toggle = (next: boolean) => {
        setCollapsed(next);
        rerender((x) => x + 1);
    };
    const expand = useRef(toggle);
    expand.current = toggle;

    // Set by tapping a pin on the map (or just after adding the question)
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout>;
        let later: ReturnType<typeof setTimeout>;
        const react = (key: number | null) => {
            if (key !== questionKey) return;
            // `showQuestion` sets the panel right after the question
            later = setTimeout(() => {
                if (panel.get() === "map") return;
                expand.current(false);
                setHighlighted(true);
                clearTimeout(timer);
                timer = setTimeout(() => setHighlighted(false), 1600);
                requestAnimationFrame(() => {
                    const still = window.matchMedia(
                        "(prefers-reduced-motion: reduce)",
                    ).matches;
                    root.current?.scrollIntoView({
                        block: "start",
                        behavior: still ? "auto" : "smooth",
                    });
                });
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
        "relative mx-2 my-2 scroll-mt-2 overflow-hidden rounded-md border border-border bg-card text-left text-foreground",
        highlighted && "ring-2 ring-ring",
        className,
    );
    const band = style
        ? { backgroundColor: style.fill, color: style.ink }
        : undefined;
    const showOnMap = () => showQuestion(questionKey, "map");
    const flags = [hidden && "Hidden", locked && "Locked"].filter(Boolean);

    if (collapsed) {
        return (
            <section ref={root} className={frame}>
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
                                    answer ?? "Not answered yet",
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
        <section ref={root} className={frame}>
            <div className="relative" style={band}>
                {style && (
                    <PatternFill pattern={style.pattern} ink={style.ink} />
                )}
                {type === "measuring" && <BandDrawing type={type} />}
                <div className="relative flex items-center gap-2 p-2 pt-3">
                    <button
                        type="button"
                        onClick={showOnMap}
                        aria-label={`Show question ${number} on the map`}
                        className="flex min-h-11 shrink-0 flex-col items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
                    >
                        <Disc number={number} color={color} />
                        <span className="text-xs">Map</span>
                    </button>
                    <TypeIcon type={type} />
                    <div className="min-w-0 flex-1">
                        <h2 className="break-words text-[17px] font-semibold leading-tight">
                            {title}
                        </h2>
                        {!picker && (
                            <p className="break-words text-[13px]">{line}</p>
                        )}
                        {(sub || flags.length > 0 || (colorblind && style)) && (
                            <p className="text-xs">
                                {[
                                    sub,
                                    colorblind && style && `${style.name} pin`,
                                    ...flags,
                                ]
                                    .filter(Boolean)
                                    .join(" · ")}
                            </p>
                        )}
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
                {picker && (
                    <div className="relative px-2 pb-2">
                        <button
                            type="button"
                            disabled={locked}
                            aria-expanded={picking}
                            onClick={() => setPicking(!picking)}
                            className={cn(
                                BUTTON,
                                "w-full justify-between py-1 text-left text-[15px] font-semibold",
                            )}
                        >
                            <span className="min-w-0 break-words">{line}</span>
                            {picking ? (
                                <ChevronUp
                                    aria-hidden
                                    className="size-5 shrink-0"
                                />
                            ) : (
                                <ChevronDown
                                    aria-hidden
                                    className="size-5 shrink-0"
                                />
                            )}
                        </button>
                    </div>
                )}
                {picker && picking && !locked && (
                    <div className="relative border-t border-border bg-background p-2">
                        {picker(() => setPicking(false))}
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

            <div className="flex flex-col gap-3 p-2">
                {$hider.enabled && number > 0 && (
                    <HiderAnswerBox questionKey={questionKey} />
                )}
                {children}
            </div>

            <div className="flex flex-wrap items-stretch gap-1 border-t border-border p-2 *:flex-1">
                <SendQuestionButton questionKey={questionKey} />
                <button
                    type="button"
                    className={cn(BUTTON, "flex-col py-1 text-xs")}
                    onClick={copy.copy}
                >
                    {copy.state === "copied" ? (
                        <Check aria-hidden className="size-4" />
                    ) : (
                        <Braces aria-hidden className="size-4" />
                    )}
                    {copy.state === "copied" ? "Copied" : "Copy"}
                </button>
                <button
                    type="button"
                    aria-pressed={locked}
                    className={cn(
                        BUTTON,
                        "flex-col py-1 text-xs",
                        locked && BUTTON_SELECTED,
                    )}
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
                    className={cn(
                        BUTTON,
                        "flex-col py-1 text-xs",
                        hidden && BUTTON_SELECTED,
                    )}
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
                        <button
                            type="button"
                            className={cn(BUTTON, "flex-col py-1 text-xs")}
                        >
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
            {copy.state !== "idle" && copy.state !== "copied" && (
                <div className="flex flex-col gap-2 px-2 pb-2">
                    <p className="text-xs">
                        Copying is blocked. Select the text and copy it.
                    </p>
                    <textarea
                        readOnly
                        rows={5}
                        value={copy.state}
                        onFocus={(e) => e.target.select()}
                        className="w-full rounded-md border border-input bg-background p-2 text-xs"
                    />
                    <button
                        type="button"
                        className={BUTTON}
                        onClick={copy.close}
                    >
                        Close
                    </button>
                </div>
            )}
        </section>
    );
};
