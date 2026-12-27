import { useStore } from "@nanostores/react";
import {
    BookOpen,
    ChevronDown,
    ChevronUp,
    Eye,
    EyeOff,
    Lock,
    LockOpen,
    MoreHorizontal,
    Trash2,
} from "lucide-react";
import { atom, computed } from "nanostores";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-toastify";

import { seekersPoint, startEntry } from "@/components/AddQuestionDialog";
import { Countdown } from "@/components/game/Countdown";
import { ProposePenalty } from "@/components/game/ProposePenalty";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { HiderAnswerBox, OtherAnswers } from "@/components/HiderAnswerBox";
import { formatCoordinates } from "@/components/LatLngPicker";
import { PatternFill } from "@/components/PatternFill";
import { openRulebook } from "@/components/rulebook/Rulebook";
import { SendQuestionButton } from "@/components/SendQuestionButton";
import { TypeIcon } from "@/components/TypeIcon";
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
import {
    askWhen,
    catalog,
    drawRandom,
    listQuestions,
    queuedText,
    stateOf,
    useAsked,
} from "@/lib/game/catalog";
import {
    ask,
    asks,
    blockedNow,
    gameClock,
    gameNow,
    hold,
    queue,
    replies,
    second,
    sizeNow,
    unqueue,
} from "@/lib/game/ledger";
import { deadlineOf, isRevealed } from "@/lib/game/model";
import { subjectOf } from "@/lib/game/rules";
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
import { stageOf, visibleTo } from "@/lib/share/gameRoom";
import { room, takeBackQuestion } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";
import { isLineQuestion } from "@/maps/lines";
import type { Question } from "@/maps/schema";

import { BUTTON, useEdition } from "./shared";

/** The one expanded card; undefined until chosen, which means the newest. */
const openCard = atom<number | null | undefined>(undefined);

const FOOTER_BUTTON =
    "inline-flex min-h-10 flex-1 items-center justify-center gap-1 rounded-md text-xs text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:font-semibold aria-pressed:text-foreground";

/** Makes the shared send button look like the other footer buttons. */
const SEND_LIKE_FOOTER =
    "flex flex-1 [&>button]:h-auto [&>button]:min-h-10 [&>button]:w-full [&>button]:gap-1 [&>button]:px-1 [&>button]:text-xs [&>button]:font-normal [&>button]:text-muted-foreground";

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

const sentAt = (question?: Question) => {
    const at = (question?.data as { submittedAt?: number })?.submittedAt;
    if (at === undefined) return "";
    const time = new Date(at).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
    });
    return `, sent ${time}`;
};

/** How a question ended without an answer, once it may be known; else null. */
const useClosed = (key: number) =>
    useStore(
        useMemo(
            () =>
                computed([replies, second], (all, now) => {
                    const reply = all.find((r) => r.key === key);
                    return reply &&
                        reply.outcome !== "answered" &&
                        isRevealed(reply, now || gameNow())
                        ? reply.outcome
                        : null;
                }),
            [key],
        ),
    );

const CLOSED_TEXT = {
    veto: "Vetoed by the hiders",
    cannot: "The hiders cannot answer",
    randomize: "Randomized by the hiders",
};

/** Says so once the time to answer is over. */
const LateNote = ({ askKey }: { askKey: number }) => {
    const late = useStore(
        useMemo(
            () =>
                computed([second, asks, gameClock], (now, all, clock) => {
                    const asked = all.find((a) => a.key === askKey);
                    return (
                        !!clock && !!asked?.at && now > deadlineOf(asked, clock)
                    );
                }),
            [askKey],
        ),
    );
    return late ? (
        <p className="text-[13px]">
            Time is up. The hiders&apos; clock stands still.
        </p>
    ) : null;
};

/** Submits a draft, or lets it wait until asking is allowed. */
const DraftActions = ({
    question,
    lineMissing,
}: {
    question: Question;
    lineMissing: boolean;
}) => {
    const now = useStore(second) || gameNow();
    const game = useAsked();
    const waiting = useStore(queue);
    const $questions = useStore(questions);
    useStore(gameClock);
    useStore(hold);
    const blocked = blockedNow(now);
    const state = stateOf(subjectOf(question), game);
    const number =
        blocked?.why === "waiting"
            ? questionNumber($questions, blocked.key)
            : 0;

    if (waiting?.key === question.key && !state.blocked) {
        return (
            <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 text-[15px] font-semibold tabular-nums">
                    {queuedText(blocked, now, number)}
                </p>
                <button
                    type="button"
                    className={cn(actionClass, "shrink-0 font-normal")}
                    onClick={unqueue}
                >
                    Do not ask
                </button>
            </div>
        );
    }
    return (
        <>
            {!state.blocked && state.times > 0 && (
                <p className="text-[13px]">
                    Asked before: the hiders draw {state.cost} times.
                </p>
            )}
            <button
                type="button"
                className={primaryClass}
                disabled={
                    lineMissing || state.blocked || blocked?.why === "found"
                }
                onClick={() => ask({ key: question.key })}
            >
                {state.blocked
                    ? CLOSED_TEXT.veto
                    : lineMissing
                      ? "Choose your line below"
                      : blocked
                        ? askWhen(blocked, number)
                        : "Submit to hiders"}
            </button>
        </>
    );
};

/** After Randomize: draws the question which takes this one's place. */
const RandomDraw = ({ question }: { question: Question }) => {
    const chosen = useEdition();
    const size = useStore(sizeNow);
    const game = useAsked();
    const $questions = useStore(questions);
    // Worked out from the old key, so that every seeker sees it was drawn
    const drawnKey = (question.key + 0.618034) % 1;
    const drawn = questionNumber($questions, drawnKey);
    if (drawn) {
        return <p className="text-[13px]">Drawn: question {drawn}.</p>;
    }
    const draw = () => {
        const entries = catalog(chosen, size, seekersPoint());
        const next = drawRandom(
            question.id,
            listQuestions(entries, game),
            subjectOf(question),
        );
        if (next) startEntry(next, drawnKey);
        else toast.info("No open question of this kind is left.");
    };
    return (
        <button type="button" className={primaryClass} onClick={draw}>
            Draw a random question
        </button>
    );
};

/** A part of the question which can be changed by tapping it. */
export interface Picker {
    label: string;
    /** Shown before the label. */
    icon?: React.ReactNode;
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
    const inRoom = !!useStore(room);
    const [picking, setPicking] = useState<number | null>(null);
    const [highlighted, setHighlighted] = useState(false);
    const [closedAlone, setClosedAlone] = useState(false);
    const [more, setMore] = useState(false);
    const root = useRef<HTMLElement>(null);
    const closed = useClosed(questionKey);

    const number = questionNumber($questions, questionKey);
    const style = color ? pinStyle(color, colorblind) : null;
    const question = $questions.find((q) => q.key === questionKey);
    const stage = inRoom && question ? stageOf(question) : null;
    const hiding = inRoom && $hider.enabled;
    const lineMissing =
        !!question && isLineQuestion(question) && !(question.data as any).line;
    /** In a room, only drafts of seekers can still be changed. */
    const fixed = hiding || (stage !== null && stage !== "draft");
    const isLocked = locked || fixed;
    /** In a room the location goes beside what is asked, to save height. */
    const beside = inRoom && !!color;
    const newest = $questions.findLast(
        (q) => !hiding || visibleTo("hider", q),
    )?.key;
    // Cards outside the list, as in the tutorial, open and close on their own
    const collapsed = number
        ? ($openCard === undefined ? newest : $openCard) !== questionKey
        : closedAlone;

    // The pin on the map and the card's controls follow `drag`
    useEffect(() => {
        if (fixed && !locked) setLocked(true);
    }, [fixed, locked]);

    // A veto ends the question, so its card closes
    useEffect(() => {
        if (closed === "veto" && !collapsed && number) openCard.set(null);
    }, [closed]);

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
        setMore(false);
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
    const flags = [hidden && "Hidden", locked && !fixed && "Locked"].filter(
        Boolean,
    );
    const line = pickers.map((x) => x.label).join(" ");
    const open = picking === null ? undefined : pickers[picking];

    /** A row below the card, or in a room behind the "More" button. */
    const actions = (
        <div className="flex flex-wrap gap-1 px-2 pb-1">
            {!hiding && (
                <div className={SEND_LIKE_FOOTER}>
                    <SendQuestionButton questionKey={questionKey} />
                </div>
            )}
            {/* In a room submitting locks; an earlier lock can still be undone */}
            {!hiding && (!inRoom || (locked && !fixed)) && (
                <button
                    type="button"
                    aria-pressed={isLocked}
                    disabled={fixed}
                    className={cn(FOOTER_BUTTON, "disabled:opacity-50")}
                    onClick={() => setLocked(!locked)}
                >
                    {isLocked ? (
                        <Lock aria-hidden className="size-4" />
                    ) : (
                        <LockOpen aria-hidden className="size-4" />
                    )}
                    {isLocked ? "Locked" : "Lock"}
                </button>
            )}
            <button
                type="button"
                className={FOOTER_BUTTON}
                onClick={() => openRulebook(type)}
            >
                <BookOpen aria-hidden className="size-4" />
                Rule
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
            {question &&
                number > 0 &&
                (stageOf(question) === "answered" || closed === "cannot") && (
                    <ProposePenalty
                        askKey={questionKey}
                        reason={`Question ${number}: ${title}`}
                    />
                )}
            {/* Deleting a vetoed question would make it askable again */}
            {!hiding && closed !== "veto" && (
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
            )}
        </div>
    );

    if (collapsed) {
        return (
            <section ref={root} className={cn(frame, "my-1")}>
                <div className="flex items-stretch">
                    <button
                        type="button"
                        onClick={showOnMap}
                        aria-label={`Show question ${number} on the map`}
                        className="flex min-h-11 items-center px-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                        <Disc number={number} color={color} />
                    </button>
                    <button
                        type="button"
                        aria-expanded={false}
                        onClick={() => toggle(false)}
                        className="flex min-h-11 min-w-0 flex-1 items-center gap-2 pr-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                        <TypeIcon type={type} className="size-5" />
                        <span className="min-w-0 flex-1 break-words">
                            <span className="block text-[13px] font-semibold">
                                {title}: {line}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                                {[
                                    closed
                                        ? CLOSED_TEXT[closed]
                                        : stage === "draft"
                                          ? "Draft"
                                          : stage === "submitted"
                                            ? "Waiting for answer"
                                            : (answer ?? "Not answered"),
                                    colorblind && style && `${style.name} pin`,
                                    ...flags,
                                ]
                                    .filter(Boolean)
                                    .join(" · ")}
                            </span>
                            {stage === "submitted" && !closed && (
                                <Countdown askKey={questionKey} />
                            )}
                        </span>
                        <ChevronDown aria-hidden className="size-5 shrink-0" />
                    </button>
                </div>
            </section>
        );
    }

    return (
        <section ref={root} className={cn(frame, "my-1.5")}>
            <div className={cn("relative", !fixed && "pb-0.5")} style={band}>
                {style && (
                    <PatternFill pattern={style.pattern} ink={style.ink} />
                )}
                <div className="relative flex items-center gap-1 px-1 py-0.5">
                    <button
                        type="button"
                        onClick={showOnMap}
                        aria-label={`Show question ${number} on the map`}
                        className="flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
                    >
                        <Disc number={number} color={color} />
                    </button>
                    <TypeIcon type={type} className="size-6" />
                    <div className="min-w-0 flex-1">
                        <h2 className="break-words text-[15px] font-semibold leading-tight">
                            {title}
                        </h2>
                        {/* What can't be changed needs no buttons */}
                        {fixed && (
                            <p className="break-words text-[15px] font-semibold leading-tight">
                                {line}
                            </p>
                        )}
                        <p className="break-words text-xs tabular-nums">
                            {[
                                sub,
                                !hiding &&
                                    pin &&
                                    formatCoordinates(pin.lat, pin.lng),
                                colorblind && style && `${style.name} pin`,
                                ...flags,
                                stage === "draft" && "Draft",
                                !inRoom && answer === null && "Not answered",
                            ]
                                .filter(Boolean)
                                .join(" · ")}
                        </p>
                        {!hiding && stage === "submitted" && !closed && (
                            <Countdown
                                askKey={questionKey}
                                className="text-inherit"
                            />
                        )}
                    </div>
                    {inRoom && (
                        <button
                            type="button"
                            aria-expanded={more}
                            aria-label={`More actions for question ${number}`}
                            onClick={() => setMore(!more)}
                            className="flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
                        >
                            <MoreHorizontal aria-hidden className="size-5" />
                        </button>
                    )}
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
                {!fixed && (
                    <div className={beside ? "flex items-center" : undefined}>
                        <div
                            className={cn(
                                "relative flex flex-wrap gap-x-3 px-2",
                                beside && "min-w-0 flex-1 pr-0",
                            )}
                        >
                            {pickers.map((picker, i) => (
                                <button
                                    key={i}
                                    type="button"
                                    disabled={isLocked}
                                    aria-expanded={picking === i}
                                    onClick={() =>
                                        setPicking(picking === i ? null : i)
                                    }
                                    className="flex min-h-10 min-w-0 items-center gap-1 rounded-md text-left text-[15px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current disabled:cursor-not-allowed"
                                >
                                    {picker.icon}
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
                        {beside && location}
                    </div>
                )}
                {open && !isLocked && (
                    <div className="relative mb-1 border-y border-border bg-background p-2">
                        {open.content(() => setPicking(null))}
                    </div>
                )}
                {!fixed && !beside && (
                    <div className="relative">{location}</div>
                )}
            </div>

            {inRoom && more && <div className="border-b pt-1">{actions}</div>}

            {status && (
                <div
                    className="flex flex-wrap items-center gap-2 px-2 pt-1 text-[13px]"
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

            <div className="flex flex-col gap-2 p-2">
                {!$hider.enabled && stage === "draft" && question && (
                    <DraftActions
                        question={question}
                        lineMissing={lineMissing}
                    />
                )}
                {stage === "submitted" && !closed && (
                    <LateNote askKey={questionKey} />
                )}
                {closed && (
                    <p className="text-[15px] font-semibold">
                        {CLOSED_TEXT[closed]}
                        {closed === "randomize"
                            ? ". Another question takes its place."
                            : ". The map stays as it is."}
                    </p>
                )}
                {!$hider.enabled && closed === "randomize" && question && (
                    <RandomDraw question={question} />
                )}
                {!$hider.enabled && stage === "submitted" && !closed && (
                    <div className="flex items-center justify-between gap-2">
                        <p className="min-w-0 text-[15px] font-semibold">
                            Waiting for the hiders{sentAt(question)}
                        </p>
                        <button
                            type="button"
                            className={cn(actionClass, "shrink-0 font-normal")}
                            onClick={() => {
                                takeBackQuestion(questionKey);
                                setLocked(false);
                            }}
                        >
                            Take back
                        </button>
                    </div>
                )}
                {$hider.enabled && number > 0 && (
                    <HiderAnswerBox questionKey={questionKey} />
                )}
                {$hider.enabled && number > 0 ? (
                    <OtherAnswers questionKey={questionKey}>
                        {children}
                    </OtherAnswers>
                ) : (
                    !closed && children
                )}
            </div>

            {!inRoom && actions}
        </section>
    );
};
