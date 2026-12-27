import { persistentAtom } from "@nanostores/persistent";
import { useStore } from "@nanostores/react";
import {
    Check,
    ChevronDown,
    ClipboardCheck,
    Copy,
    Lock,
    RotateCw,
    TriangleAlert,
    Undo2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "react-toastify";

import { noticeToast } from "@/components/game/NoticeToast";
import { NotSent, useDelivery } from "@/components/game/NotSent";
import { pickAnswer } from "@/lib/answerPreviews";
import { panel } from "@/lib/appearance";
import {
    hidingRadiusUnits,
    questions,
} from "@/lib/context";
import {
    asks,
    gameClock,
    gameNow,
    houseRules,
    isSentReply,
    replies,
    second,
} from "@/lib/game/ledger";
import {
    type Ask,
    cardsFor,
    type GameClock,
    isLate,
    type Reply,
} from "@/lib/game/model";
import { hider, runningEndgame } from "@/lib/hider";
import {
    answerText,
    ensureHiderController,
    hiderAnswers,
    holdPicks,
    holdUntil,
    isSentCurrent,
    retryAnswer,
    sendAnswer,
    setBasis,
    showNow,
    undoSent,
} from "@/lib/hiderController";
import { stageOf } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";
import { zoneRadius } from "@/lib/zoneRadius";
import { currentAnswerId } from "@/maps/answers";
import {
    askedAt,
    determineBasis,
    type HiderAnswer,
    inEndgameAt,
} from "@/maps/hiderAnswer";
import { isLineQuestion } from "@/maps/lines";
import type { Question } from "@/maps/schema";

import { answerText as savedAnswer } from "./cards/answerLabels";
import { DeadlineLabel } from "./game/AnswerTimer";
import { CardCount } from "./game/CardCount";
import { CardsLine } from "./game/CardReminder";
import { Countdown } from "./game/Countdown";
import { ReplyActions } from "./game/ReplyActions";
import { UndoReply, useReplyUndo } from "./game/Undo";
import {
    actionClass,
    boxClass,
    checkClass,
    primaryClass,
} from "./hider/styles";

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
        noticeToast(ClipboardCheck, "Copied", {
            detail: text,
            toastId: "hider-copy",
        });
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
        <div className="flex items-center gap-2">
            <p className="flex min-w-0 flex-1 gap-2 text-[13px]">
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
                className={cn(actionClass, "min-w-0 max-w-[45%] break-words")}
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
    quiet,
}: {
    heading: string;
    label: string;
    done?: boolean;
    /** The heading is only read out. */
    quiet?: boolean;
}) {
    return (
        // Beside the buttons where both fit, else above them
        <div role="status" className="min-w-0 flex-[999_1_8rem]">
            <p
                className={cn(
                    "flex items-center gap-1.5 text-[13px] font-semibold leading-tight text-muted-foreground",
                    quiet && "sr-only",
                )}
            >
                {done && <Lock className="size-3.5" aria-hidden />}
                {heading}
            </p>
            <p className="break-words text-2xl font-bold leading-tight">
                {label}
            </p>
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

const clockTime = (at: number) =>
    new Date(at).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
    });

/** Set once a hider has held an answer back, and so knows what it does. */
const heldSendKnown = persistentAtom<string>("heldSendKnown", "");

/** The time left and what the question gives. */
function OpenHead({
    ask,
    clock,
    now,
}: {
    ask: Ask;
    clock: GameClock | null;
    now: number;
}) {
    const rules = useStore(houseRules);
    const cards = cardsFor(ask, undefined, clock, now, rules);
    const stopped =
        !!clock &&
        rules.clockStops !== false &&
        isLate(ask, undefined, clock, now);
    return (
        <div className="flex items-center gap-3">
            <Countdown askKey={ask.key} className="shrink-0 text-2xl" />
            {cards && !stopped ? (
                <CardCount cards={cards} />
            ) : (
                <p className="min-w-0 flex-1 text-right text-[13px] font-semibold leading-snug text-destructive">
                    {!cards &&
                        !stopped &&
                        "Late: you draw no cards for this one."}
                    {!cards && stopped && "No cards. "}
                    {stopped && "Your hiding time stands still until you send."}
                </p>
            )}
        </div>
    );
}

/** How a question ended, before or without an answer on the question. */
function Replied({
    told,
    mine,
    now,
}: {
    told: Reply;
    mine: boolean;
    now: number;
}) {
    const held = told.revealAt > now;
    const who = mine ? "Sent" : "Another hider sent it";
    const undo = useReplyUndo(told.key);
    const undoButton = undo > 0 && (
        <UndoReply
            askKey={told.key}
            seconds={undo}
            className={cn(actionClass, "flex-auto")}
        />
    );

    if (told.outcome !== "answered") {
        return (
            <div className="flex flex-wrap items-center gap-2">
                <Verdict
                    done
                    heading={
                        told.outcome === "cannot"
                            ? "Sent"
                            : "No cards for this one"
                    }
                    label={
                        told.outcome === "veto"
                            ? "Vetoed"
                            : told.outcome === "randomize"
                              ? "Randomized"
                              : "Cannot answer"
                    }
                />
                {undoButton}
            </div>
        );
    }

    return (
        <div className="flex flex-wrap items-center gap-2">
            <Verdict
                done
                heading={
                    held
                        ? `${who}. The seekers see it at the deadline, ${clockTime(told.revealAt)}`
                        : who
                }
                label={told.label ?? ""}
            />
            {!held && undoButton}
            {held && (
                <div className="flex flex-auto flex-wrap gap-2">
                    <button
                        type="button"
                        className={cn(actionClass, "flex-auto")}
                        onClick={() => attempt(() => showNow(told.key))}
                    >
                        Show it now
                    </button>
                    {undoButton || (
                        <button
                            type="button"
                            className={cn(actionClass, "flex-auto")}
                            onClick={() => attempt(() => undoSent(told.key))}
                        >
                            <Undo2 className="size-4" aria-hidden />
                            Change
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}

export function HiderAnswerBox({ questionKey }: { questionKey: number }) {
    const state = useStore(hider);
    const list = useStore(questions);
    const answers = useStore(hiderAnswers);
    const radius = useStore(zoneRadius);
    const unit = useStore(hidingRadiusUnits);
    const inRoom = !!useStore(room);
    const ask = useStore(asks).find((a) => a.key === questionKey);
    const clock = useStore(gameClock);
    const told = useStore(replies).find(
        (r) => r.key === questionKey && !r.reopened && isSentReply(r.key),
    );
    const now = useStore(second) || gameNow();
    const holdTaps = !!useStore(holdPicks)[questionKey];
    const knowsHeld = !!useStore(heldSendKnown);
    const undo = useReplyUndo(questionKey);
    const records = [`q:reply-${questionKey}`, `q:${questionKey}`];
    const delivery = useDelivery(...records);

    const question = list.find((q) => q.key === questionKey);
    if (!state.enabled || !question) return null;

    const box =
        "flex flex-col gap-1.5 rounded-md border-2 border-primary p-2 text-[15px]";
    const top = "flex flex-wrap items-center gap-2";
    const buttons = "flex max-w-full flex-auto flex-wrap gap-2";
    const sent = state.sent[questionKey];

    const current = !!sent && isSentCurrent(question, state);
    // In a room, "sent" means that the question holds an answer
    const holds = !inRoom || currentAnswerId(question) !== null;

    if (
        inRoom &&
        told &&
        (told.outcome !== "answered" ||
            // Without a patch my own answer is about to be on the question
            (currentAnswerId(question) === null && (!!told.patch || !sent)))
    ) {
        return (
            <div className={box}>
                <Replied told={told} mine={!!sent} now={now} />
                <NotSent keys={records} />
                <CardsLine askKey={questionKey} />
            </div>
        );
    }

    const open = inRoom && stageOf(question) === "submitted";
    const head = open && ask && <OpenHead ask={ask} clock={clock} now={now} />;
    const actions = <ReplyActions askKey={questionKey} />;
    const deadline = open ? holdUntil(ask, clock, now) : null;

    if (sent && current && holds) {
        return (
            <div className={box}>
                <div className={top}>
                    <Verdict
                        done={delivery === "sent"}
                        heading={
                            delivery === "sent"
                                ? `Sent ${new Date(sent.at).toLocaleTimeString(
                                      [],
                                      { hour: "2-digit", minute: "2-digit" },
                                  )}`
                                : "Your answer"
                        }
                        label={sent.label}
                    />
                    <div className={buttons}>
                        {!inRoom && (
                            <CopyButton
                                text={answerText(question, sent.label)}
                            />
                        )}
                        {undo > 0 ? (
                            <UndoReply
                                askKey={questionKey}
                                seconds={undo}
                                className={cn(actionClass, "flex-auto")}
                            />
                        ) : (
                            <button
                                type="button"
                                className={cn(actionClass, "flex-auto")}
                                onClick={() =>
                                    attempt(() => undoSent(questionKey))
                                }
                            >
                                <Undo2 className="size-4" aria-hidden />
                                {inRoom ? "Change" : "Undo"}
                            </button>
                        )}
                    </div>
                </div>
                <NotSent keys={records} />
                <Mismatch
                    question={question}
                    answerId={sent.answerId}
                    label={sent.label}
                />
                <CardsLine askKey={questionKey} />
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
                <div className="flex flex-wrap items-center gap-2">
                    <Verdict
                        done
                        heading="Sent"
                        label={savedAnswer(question) ?? ""}
                    />
                    {undo > 0 && (
                        <UndoReply
                            askKey={questionKey}
                            seconds={undo}
                            className={cn(actionClass, "flex-auto")}
                        />
                    )}
                </div>
                {answer?.status === "ok" && (
                    <Mismatch
                        question={question}
                        answerId={answer.answerId}
                        label={answer.label}
                    />
                )}
                <CardsLine askKey={questionKey} />
            </div>
        );
    }

    if (basis === "station" && !state.station) {
        return (
            <div className={box}>
                {head}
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
                {actions}
            </div>
        );
    }

    const then = inEndgameAt(state, askedAt(question, state));
    const since =
        then === !!runningEndgame(state)
            ? ""
            : then
              ? "The endgame has stopped since they asked."
              : "The endgame started after they asked.";
    // Large, as the wrong place gives a wrong answer
    const basisNote = (
        <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 text-[17px] font-semibold leading-tight">
                {basis === "station"
                    ? "From your station"
                    : then
                      ? "Endgame when asked: answer from your spot"
                      : "From your spot, your choice"}
                {since && (
                    <span className="block text-[13px] font-normal">
                        {since}
                    </span>
                )}
            </p>
            {canSwitch && (
                <button
                    type="button"
                    className={cn(actionClass, "shrink-0 px-2 text-[13px]")}
                    onClick={() => setBasis(question, otherBasis)}
                >
                    Use your {otherBasis}
                </button>
            )}
        </div>
    );
    // The answer stands right above, so its name is not said twice
    let reason = answer?.status === "ok" ? answer.reason : "";
    if (answer?.status === "ok" && reason.startsWith(`${answer.label} is `)) {
        reason = `It${reason.slice(answer.label.length)}`;
    }

    return (
        <div className={box} aria-busy={loading}>
            {head}
            {sent && !current && (
                <p className="text-[13px] font-semibold">
                    This question changed since you sent &quot;{sent.label}
                    &quot;. Check the new answer and send it again.
                </p>
            )}

            {basisNote}

            {!answer ? (
                <p role="status">Working out your answer…</p>
            ) : answer.status === "unknown" ? (
                <>
                    <div className="flex items-center gap-2">
                        <p role="status" className="flex min-w-0 flex-1 gap-2">
                            <TriangleAlert
                                className="mt-0.5 size-4 shrink-0 text-destructive"
                                aria-hidden
                            />
                            <span className="min-w-0 break-words">
                                No answer yet. {answer.message}
                                {inRoom && " You can tap an answer below."}
                            </span>
                        </p>
                    </div>
                    {deadline !== null && (
                        <label className={checkClass}>
                            <input
                                type="checkbox"
                                className={boxClass}
                                checked={holdTaps}
                                onChange={(e) =>
                                    holdPicks.setKey(
                                        questionKey,
                                        e.target.checked,
                                    )
                                }
                            />
                            Show a tapped answer only at the deadline,{" "}
                            {clockTime(deadline)}
                        </label>
                    )}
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
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <Verdict
                            quiet={!loading}
                            heading={
                                loading
                                    ? "Your answer, updating…"
                                    : "Your answer"
                            }
                            label={answer.label}
                        />
                        {answer.closeCall && (
                            <p className="flex max-w-full items-center gap-1.5 text-[13px] leading-tight">
                                <TriangleAlert
                                    className="size-4 shrink-0 text-destructive"
                                    aria-hidden
                                />
                                <span className="max-w-[10rem]">
                                    <b className="block">Close call</b>
                                    Moving a little could change it.
                                </span>
                            </p>
                        )}
                    </div>
                    <div className="flex items-center gap-2">
                        <p className="min-w-0 flex-1 break-words text-[13px] tabular-nums leading-snug">
                            {reason}
                        </p>
                    </div>
                    <div className="flex gap-2">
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
                                "min-h-12 min-w-0 flex-1 px-2",
                            )}
                            disabled={loading}
                            onClick={() =>
                                attempt(() => sendAnswer(questionKey))
                            }
                        >
                            <Check className="size-4 shrink-0" aria-hidden />
                            {inRoom ? "Send now" : "Mark as sent"}
                        </button>
                        {deadline !== null && (
                            <button
                                type="button"
                                className={cn(
                                    actionClass,
                                    "min-h-12 min-w-0 flex-[1.3] px-2",
                                )}
                                disabled={loading}
                                onClick={() => {
                                    heldSendKnown.set("yes");
                                    attempt(() =>
                                        sendAnswer(questionKey, {
                                            atDeadline: true,
                                        }),
                                    );
                                }}
                            >
                                <DeadlineLabel deadline={deadline} now={now} />
                            </button>
                        )}
                    </div>
                    <Mismatch
                        question={question}
                        answerId={answer.answerId}
                        label={answer.label}
                    />
                </>
            )}

            {actions}
            {answer?.status === "ok" && deadline !== null && !knowsHeld && (
                <p className="text-[13px] leading-snug text-muted-foreground">
                    Send at deadline: the seekers see it at{" "}
                    {clockTime(deadline)}. You can undo it until then.
                </p>
            )}
        </div>
    );
}

export default HiderAnswerBox;
