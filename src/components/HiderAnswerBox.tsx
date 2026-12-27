import { useStore } from "@nanostores/react";
import {
    Check,
    ChevronDown,
    Copy,
    Lock,
    RotateCw,
    TriangleAlert,
    Undo2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "react-toastify";

import { pickAnswer } from "@/lib/answerPreviews";
import { panel } from "@/lib/appearance";
import { hidingRadius, hidingRadiusUnits, questions } from "@/lib/context";
import { hider, type HiderBasis } from "@/lib/hider";
import {
    answerText,
    ensureHiderController,
    hiderAnswers,
    isSentCurrent,
    retryAnswer,
    sendAnswer,
    setBasis,
    undoSent,
} from "@/lib/hiderController";
import { stageOf } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";
import { currentAnswerId } from "@/maps/answers";
import { determineBasis, type HiderAnswer } from "@/maps/hiderAnswer";
import { isLineQuestion } from "@/maps/lines";
import type { Question } from "@/maps/schema";

import { answerText as savedAnswer } from "./cards/answerLabels";
import { actionClass, primaryClass } from "./hider/styles";

// Cards import this box, so answers are kept up to date from app start
ensureHiderController();

const SIMPLE_LABELS: Record<string, string> = {
    yes: "Inside",
    no: "Outside",
    warmer: "Warmer",
    colder: "Colder",
    same: "Same",
    different: "Different",
    shorter: "Shorter",
    longer: "Longer",
    closer: "Closer",
    further: "Further",
    none: "Not within reach",
};

const savedLabel = (question: Question, id: string) =>
    (question.id === "tentacles"
        ? (question.data.location as any)?.properties?.name
        : undefined) ??
    (isLineQuestion(question)
        ? { same: "Yes", different: "No" }[id]
        : SIMPLE_LABELS[id]) ??
    "another answer";

const copy = async (text: string) => {
    try {
        await navigator.clipboard.writeText(text);
        toast.success(`Copied "${text}"`, { toastId: "hider-copy" });
    } catch {
        toast.error(`Could not copy. Type it yourself: ${text}`, {
            toastId: "hider-copy",
        });
    }
};

const attempt = (action: () => unknown) => {
    try {
        action();
    } catch {
        toast.error("Could not save the answer on the question. Try again.", {
            toastId: "hider-save",
        });
    }
};

const basisText = (basis: HiderBasis) =>
    basis === "station" ? "From your station" : "From your spot, endgame";

function CopyButton({ text }: { text: string }) {
    return (
        <button
            type="button"
            className={actionClass}
            onClick={() => copy(text)}
        >
            <Copy className="size-4" aria-hidden />
            Copy answer
        </button>
    );
}

/** Says when the question's saved answer isn't the hider's one. */
function Mismatch({
    question,
    answerId,
    label,
}: {
    question: Question;
    answerId: string;
    label: string;
}) {
    const inRoom = !!useStore(room);
    const saved = currentAnswerId(question);
    if (saved === null || saved === answerId) return null;

    return (
        <div className="flex flex-wrap items-center gap-2">
            <p className="flex min-w-0 flex-[1_1_12rem] gap-2 text-[13px]">
                <TriangleAlert
                    className="size-4 shrink-0 text-destructive"
                    aria-hidden
                />
                <span>
                    {inRoom ? "Sent" : "The card says"}{" "}
                    <b>{savedLabel(question, saved)}</b>, your answer is{" "}
                    <b>{label}</b>.
                </span>
            </p>
            <button
                type="button"
                className={cn(actionClass, "grow")}
                onClick={() =>
                    attempt(() => pickAnswer(question.key, answerId))
                }
            >
                {inRoom ? "Send" : "Set card to"} {label}
            </button>
        </div>
    );
}

/** The answer itself: the first thing to see on the card. */
function Verdict({
    heading,
    label,
    done,
    children,
}: {
    heading: string;
    label: string;
    done?: boolean;
    children?: React.ReactNode;
}) {
    return (
        // Beside the buttons where both fit, else above them
        <div role="status" className="min-w-0 flex-[999_1_8rem]">
            <p className="flex items-center gap-1.5 text-[13px] font-semibold leading-tight text-muted-foreground">
                {done && <Lock className="size-3.5" aria-hidden />}
                {heading}
            </p>
            <p className="break-words text-2xl font-bold leading-tight">
                {label}
            </p>
            {children}
        </div>
    );
}

/** The other answers and details, out of the way once an answer is known. */
export function OtherAnswers({
    questionKey,
    children,
}: {
    questionKey: number;
    children: React.ReactNode;
}) {
    const entry = useStore(hiderAnswers)[questionKey];
    const answer = entry?.state === "ready" ? entry.answer : entry?.previous;
    const [open, setOpen] = useState(false);
    if (answer?.status === "unknown") return children;

    return (
        <div className="flex flex-col gap-2">
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className="flex min-h-10 items-center justify-between gap-2 rounded-md px-1 text-left text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                All answers and details
                <ChevronDown
                    aria-hidden
                    className={cn("size-4 shrink-0", open && "rotate-180")}
                />
            </button>
            {open && children}
        </div>
    );
}

export function HiderAnswerBox({ questionKey }: { questionKey: number }) {
    const state = useStore(hider);
    const list = useStore(questions);
    const answers = useStore(hiderAnswers);
    const radius = useStore(hidingRadius);
    const unit = useStore(hidingRadiusUnits);
    const inRoom = !!useStore(room);

    const question = list.find((q) => q.key === questionKey);
    if (!state.enabled || !question) return null;

    const box =
        "flex flex-col gap-2 rounded-md border-2 border-primary p-2 text-[15px]";
    const top = "flex flex-wrap items-center gap-2";
    const buttons = "flex max-w-full flex-auto flex-wrap gap-2";
    const sent = state.sent[questionKey];

    const current = !!sent && isSentCurrent(question, state);
    // In a room, "sent" means that the question holds an answer
    const holds = !inRoom || currentAnswerId(question) !== null;

    if (sent && current && holds) {
        return (
            <div className={box}>
                <div className={top}>
                    <Verdict
                        done
                        heading={`Sent ${new Date(sent.at).toLocaleTimeString(
                            [],
                            { hour: "2-digit", minute: "2-digit" },
                        )}`}
                        label={sent.label}
                    />
                    <div className={buttons}>
                        {!inRoom && (
                            <CopyButton
                                text={answerText(question, sent.label)}
                            />
                        )}
                        <button
                            type="button"
                            className={cn(actionClass, "flex-auto")}
                            onClick={() => attempt(() => undoSent(questionKey))}
                        >
                            <Undo2 className="size-4" aria-hidden />
                            Undo
                        </button>
                    </div>
                </div>
                <Mismatch
                    question={question}
                    answerId={sent.answerId}
                    label={sent.label}
                />
            </div>
        );
    }

    const entry = answers[questionKey];
    const loading = entry?.state !== "ready";
    const answer: HiderAnswer | undefined =
        entry?.state === "ready" ? entry.answer : entry?.previous;
    const basis = determineBasis(question, state, radius, unit);
    const otherBasis = basis === "station" ? "spot" : "station";
    // Station name questions are always about the station
    const canSwitch =
        determineBasis(
            question,
            { ...state, basisOverrides: { [questionKey]: "spot" } },
            radius,
            unit,
        ) === "spot";

    // Sent from another hider's phone, or entered by the seekers
    if (inRoom && stageOf(question) === "answered") {
        return (
            <div className={box}>
                <Verdict
                    done
                    heading="Sent"
                    label={savedAnswer(question) ?? ""}
                />
                {answer?.status === "ok" && (
                    <Mismatch
                        question={question}
                        answerId={answer.answerId}
                        label={answer.label}
                    />
                )}
            </div>
        );
    }

    if (basis === "station" && !state.station) {
        return (
            <div className={box}>
                <p>
                    Choose the stop where you arrived, and your answer appears
                    here.
                </p>
                <button
                    type="button"
                    className={cn(primaryClass, "min-h-12")}
                    onClick={() => panel.set("hider")}
                >
                    Choose your station
                </button>
            </div>
        );
    }

    return (
        <div className={box} aria-busy={loading}>
            {sent && !current && (
                <p className="text-[13px] font-semibold">
                    This question changed since you sent &quot;{sent.label}
                    &quot;. Check the new answer and send it again.
                </p>
            )}

            {!answer ? (
                <p role="status">Working out your answer…</p>
            ) : answer.status === "unknown" ? (
                <>
                    <p role="status" className="flex gap-2">
                        <TriangleAlert
                            className="mt-0.5 size-4 shrink-0 text-destructive"
                            aria-hidden
                        />
                        <span>
                            No answer yet. {answer.message}
                            {inRoom && " You can tap an answer below."}
                        </span>
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => retryAnswer(questionKey)}
                        >
                            <RotateCw className="size-4" aria-hidden />
                            Retry
                        </button>
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => panel.set("hider")}
                        >
                            Hider settings
                        </button>
                    </div>
                </>
            ) : (
                <>
                    <div className={top}>
                        <Verdict
                            heading={
                                loading
                                    ? "Your answer, updating…"
                                    : "Your answer"
                            }
                            label={answer.label}
                        >
                            <p className="break-words text-[13px] tabular-nums leading-snug">
                                {answer.reason}
                            </p>
                        </Verdict>
                        <div className={buttons}>
                            {!inRoom && (
                                <CopyButton
                                    text={answerText(question, answer.label)}
                                />
                            )}
                            <button
                                type="button"
                                // Only one filled button: a picked answer already is
                                className={cn(
                                    currentAnswerId(question) === null
                                        ? primaryClass
                                        : actionClass,
                                    "min-h-12 min-w-0 flex-auto",
                                )}
                                disabled={loading}
                                onClick={() =>
                                    attempt(() => sendAnswer(questionKey))
                                }
                            >
                                <Check
                                    className="size-4 shrink-0"
                                    aria-hidden
                                />
                                <span className="min-w-0 break-words">
                                    {inRoom
                                        ? `Send "${answer.label}"`
                                        : "Mark as sent"}
                                </span>
                            </button>
                        </div>
                    </div>
                    {answer.closeCall && (
                        <p className="flex gap-2 text-[13px] font-semibold">
                            <TriangleAlert
                                className="size-4 shrink-0"
                                aria-hidden
                            />
                            Close call: a slightly different position could
                            change this.
                        </p>
                    )}
                    <Mismatch
                        question={question}
                        answerId={answer.answerId}
                        label={answer.label}
                    />
                </>
            )}

            <div className="-my-1 flex flex-wrap items-center justify-between gap-x-2">
                <span className="text-[13px] text-muted-foreground">
                    {basisText(basis)}
                </span>
                {canSwitch && (
                    <button
                        type="button"
                        className="min-h-10 rounded-md px-1 text-[13px] font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => setBasis(question, otherBasis)}
                    >
                        Use your {otherBasis}
                    </button>
                )}
            </div>
        </div>
    );
}

export default HiderAnswerBox;
