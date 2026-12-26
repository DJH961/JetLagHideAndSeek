import { useStore } from "@nanostores/react";
import {
    Check,
    Copy,
    Lock,
    RotateCw,
    TriangleAlert,
    Undo2,
} from "lucide-react";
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
import { currentAnswerId } from "@/maps/answers";
import { determineBasis, type HiderAnswer } from "@/maps/hiderAnswer";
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
    SIMPLE_LABELS[id] ??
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
        <div className="flex flex-col gap-2">
            <p className="flex gap-2 text-[13px]">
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
                className={actionClass}
                onClick={() =>
                    attempt(() => pickAnswer(question.key, answerId))
                }
            >
                {inRoom ? "Send" : "Set card to"} {label}
            </button>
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

    const box = "flex flex-col gap-2 border-b border-border pb-3 text-[15px]";
    const sent = state.sent[questionKey];

    const current = !!sent && isSentCurrent(question, state);
    // In a room, "sent" means that the question holds an answer
    const holds = !inRoom || currentAnswerId(question) !== null;

    if (sent && current && holds) {
        return (
            <div className={box}>
                <p className="flex items-center gap-2 text-[17px] font-semibold">
                    <Lock className="size-4" aria-hidden />
                    Sent{" "}
                    {new Date(sent.at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                    })}
                    : {sent.label}
                </p>
                <Mismatch
                    question={question}
                    answerId={sent.answerId}
                    label={sent.label}
                />
                <div className={inRoom ? "grid" : "grid grid-cols-2 gap-2"}>
                    {!inRoom && (
                        <CopyButton text={answerText(question, sent.label)} />
                    )}
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => attempt(() => undoSent(questionKey))}
                    >
                        <Undo2 className="size-4" aria-hidden />
                        Undo
                    </button>
                </div>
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
                <p className="flex items-center gap-2 text-[17px] font-semibold">
                    <Lock className="size-4" aria-hidden />
                    Sent: {savedAnswer(question)}
                </p>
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
                    <p role="status" className="text-[17px] font-semibold">
                        Your answer: {answer.label}
                        {loading && (
                            <span className="ml-2 text-[13px] font-normal text-muted-foreground">
                                Updating…
                            </span>
                        )}
                    </p>
                    <p className="text-[13px] tabular-nums">{answer.reason}</p>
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

            <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] text-muted-foreground">
                    {basisText(basis)}
                </span>
                {canSwitch && (
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => setBasis(question, otherBasis)}
                    >
                        Use your {otherBasis}
                    </button>
                )}
            </div>

            {answer?.status === "ok" && (
                <div className={inRoom ? "grid" : "grid grid-cols-2 gap-2"}>
                    {!inRoom && (
                        <CopyButton text={answerText(question, answer.label)} />
                    )}
                    <button
                        type="button"
                        // Only one filled button: a picked answer already is
                        className={
                            currentAnswerId(question) === null
                                ? primaryClass
                                : actionClass
                        }
                        disabled={loading}
                        onClick={() => attempt(() => sendAnswer(questionKey))}
                    >
                        <Check className="size-4" aria-hidden />
                        {inRoom ? "Send answer" : "Mark as sent"}
                    </button>
                </div>
            )}
        </div>
    );
}

export default HiderAnswerBox;
