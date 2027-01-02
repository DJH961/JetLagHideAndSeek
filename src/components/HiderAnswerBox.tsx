import { useStore } from "@nanostores/react";
import { useState } from "react";
import { toast } from "react-toastify";

import { LateClock } from "@/components/game/LateClock";
import { noticeToast } from "@/components/game/NoticeToast";
import { Arrival, NotSent, useDelivery } from "@/components/game/NotSent";
import {
    Check,
    ChevronDown,
    ClipboardCheck,
    Copy,
    Lock,
    RotateCw,
    Send,
    Timer,
    TriangleAlert,
    Undo2,
} from "@/components/icons";
import { pickAnswer } from "@/lib/answerPreviews";
import { panel } from "@/lib/appearance";
import { hidingRadiusUnits, questions } from "@/lib/context";
import { divisions, isDivisionQuestion } from "@/lib/divisions";
import { formatDistance } from "@/lib/edition";
import { cardEffect, freeRadars } from "@/lib/game/curseEffects";
import { draws } from "@/lib/game/draw";
import {
    asks,
    confirmEntered,
    curses,
    gameClock,
    gameNow,
    houseRules,
    isAskedAlone,
    isSentReply,
    markAsked,
    replies,
    replyOf,
    second,
} from "@/lib/game/ledger";
import {
    type Ask,
    cardsFor,
    type GameClock,
    type Reply,
} from "@/lib/game/model";
import { originals } from "@/lib/game/replaced";
import { standstill } from "@/lib/game/resting";
import { PUNISHED } from "@/lib/game/rules";
import { useSending } from "@/lib/game/sending";
import {
    hider,
    hidesLocation,
    locationHidden,
    runningEndgame,
} from "@/lib/hider";
import {
    answerText,
    cancelChange,
    changeSent,
    changing,
    ensureHiderController,
    hiderAnswers,
    holdPicks,
    holdUntil,
    isChanging,
    isSentCurrent,
    retryAnswer,
    sendAnswer,
    sendChosen,
    setBasis,
    showNow,
} from "@/lib/hiderController";
import { commitPinMove } from "@/lib/pinMove";
import { stageOf } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";
import { zoneRadius } from "@/lib/zoneRadius";
import {
    type AnswerChoice,
    answerChoices,
    currentAnswerId,
} from "@/maps/answers";
import {
    askedAt,
    asksInZone,
    determineBasis,
    type HiderAnswer,
    inEndgameAt,
} from "@/maps/hiderAnswer";
import { isLineQuestion } from "@/maps/lines";
import type { Question } from "@/maps/schema";

import { answerText as savedAnswer } from "./cards/answerLabels";
import { asDistance, rejectShort, shortOfAsked } from "./cards/travel";
import { DeadlineLabel } from "./game/AnswerTimer";
import { CardCount } from "./game/CardCount";
import { CardsLine } from "./game/CardReminder";
import { Countdown } from "./game/Countdown";
import { PinOffNote } from "./game/PinOffSheet";
import { LateProof, ProofThumb } from "./game/PlayedProof";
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
    higher: "Higher",
    lower: "Lower",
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

/**
 * Sends another answer than the seekers hold, as a tap below the card does, so
 * that the reply says the same and they hear of the correction.
 */
const correct = (key: number, answerId: string, label: string) =>
    attempt(() =>
        sendChosen(key, {
            answerId,
            label,
            radius: zoneRadius.get(),
            unit: hidingRadiusUnits.get(),
        }),
    );

/** What a seeker typed in, for the hiders to confirm or correct. */
function Entered({ question, told }: { question: Question; told: Reply }) {
    const key = question.key;
    const entry = useStore(hiderAnswers)[key];
    const answer = entry?.state === "ready" ? entry.answer : entry?.previous;
    const [choices, setChoices] = useState<AnswerChoice[] | null>(null);
    const mine =
        answer?.status === "ok" &&
        answer.answerId !== currentAnswerId(question) &&
        answer.label !== told.label
            ? answer.label
            : null;
    const choose = () => {
        if (choices) return setChoices(null);
        answerChoices(question).then(setChoices, () =>
            toast.error("Could not load the answers. Try again."),
        );
    };

    return (
        <>
            <Verdict
                heading="The seekers entered"
                label={told.label ?? savedAnswer(question) ?? ""}
            />
            {mine && (
                <p className="flex gap-2 text-[13px] font-semibold">
                    <TriangleAlert
                        className="size-4 shrink-0 text-destructive"
                        aria-hidden
                    />
                    Your answer is {mine}.
                </p>
            )}
            <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                <button
                    type="button"
                    className={mine ? actionClass : primaryClass}
                    onClick={() => confirmEntered(key)}
                >
                    Confirm
                </button>
                <button
                    type="button"
                    className={mine ? primaryClass : actionClass}
                    aria-expanded={!!choices}
                    onClick={choose}
                >
                    Correct
                </button>
            </div>
            {choices && (
                <div className="grid grid-cols-2 gap-1">
                    {choices
                        .filter((x) => x.id !== currentAnswerId(question))
                        .map((x) => (
                            <button
                                key={x.id}
                                type="button"
                                className={cn(actionClass, "min-w-0")}
                                onClick={() => correct(key, x.id, x.label)}
                            >
                                {x.label}
                            </button>
                        ))}
                </div>
            )}
        </>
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
                    {inRoom ? "Sent" : "You answered"}{" "}
                    <b>{savedLabel(question, saved)}</b>, your answer is{" "}
                    <b>{label}</b>.
                </span>
            </p>
            <button
                type="button"
                className={cn(actionClass, "min-w-0 max-w-[45%] break-words")}
                onClick={() =>
                    replyOf(question.key)
                        ? correct(question.key, answerId, label)
                        : attempt(() => pickAnswer(question.key, answerId))
                }
            >
                {inRoom && <Send className="size-4 shrink-0" aria-hidden />}
                <span className="min-w-0">
                    {inRoom ? "Send" : "Change to"} {label}
                </span>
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

/** To answer by hand, out of the way once the app knows the answer. */
export function OtherAnswers({
    questionKey,
    children,
}: {
    questionKey: number;
    children: React.ReactNode;
}) {
    const entry = useStore(hiderAnswers)[questionKey];
    const answer = entry?.state === "ready" ? entry.answer : entry?.previous;
    const replacing = useStore(originals)(questionKey).length > 0;
    const type = useStore(questions).find((q) => q.key === questionKey)?.id;
    const details = replacing || type === "matching" || type === "measuring";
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
                {details ? "Answer by hand and details" : "Answer by hand"}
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
    useStore(curses);
    // One on its way, or held back while it is corrected, counts already
    const reply = useStore(replies).find((r) => r.key === ask.key);
    const effect = cardEffect(ask);
    const cards = cardsFor(ask, reply, clock, now, rules, effect);
    // By house rule a "no" gives more; the better answer is not known yet
    const more =
        rules.xNo && !reply && PUNISHED.includes(ask.type) && !freeRadars()
            ? cardsFor(ask, reply, clock, now, rules, { ...effect, no: true })
            : null;
    const head = (
        <>
            <div className="flex items-center gap-3">
                <Countdown askKey={ask.key} className="shrink-0 text-2xl" />
                {cards ? (
                    <CardCount cards={cards} />
                ) : (
                    <p className="min-w-0 flex-1 text-right text-[13px] font-semibold leading-snug text-destructive">
                        {effect.none ?? "Late: no cards"}
                    </p>
                )}
            </div>
            {!reply && <LateClock askKey={ask.key} />}
        </>
    );
    if (!more) return head;
    return (
        <div>
            {head}
            <p className="text-right text-[13px] font-semibold tabular-nums">
                If the answer is a &quot;no&quot;: draw {more.draw}, keep{" "}
                {more.keep}
            </p>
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
    const alone = !useStore(room);
    const who = alone ? "Answered" : mine ? "Sent" : "Another hider sent it";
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
                            ? who
                            : told.outcome === "randomize"
                              ? "Cards come with the new question"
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
                <ProofThumb askKey={told.key} />
                {undoButton}
                <div className="basis-full empty:hidden">
                    <LateProof askKey={told.key} />
                </div>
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
                            onClick={() => attempt(() => changeSent(told.key))}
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

/** A thermometer which ended too early: the hiders may turn it down. */
function TooShort({ question }: { question: Question }) {
    const [sure, setSure] = useState(false);
    const short = shortOfAsked(question);
    if (!short || question.id !== "thermometer") return null;
    const { distance } = question.data;
    return (
        <div className="flex items-center gap-2 rounded-md border border-dashed border-destructive p-2">
            <TriangleAlert
                aria-hidden
                className="size-5 shrink-0 text-destructive"
            />
            <p className="min-w-0 flex-1 leading-tight">
                <b>
                    Too short by {formatDistance(asDistance(short, distance!))}
                </b>
                <span className="block text-[13px]">
                    {sure
                        ? "No cards, they travel on"
                        : `At least ${formatDistance(distance!)} needed`}
                </span>
            </p>
            <button
                type="button"
                className={cn(actionClass, "shrink-0")}
                onClick={() =>
                    sure
                        ? attempt(() => rejectShort(question.key))
                        : setSure(true)
                }
            >
                {sure ? "Yes, reject" : "Reject"}
            </button>
        </div>
    );
}

/** Which zones are meant, by name; the map shows their outlines. */
function DivisionNames({ question }: { question: Question }) {
    const found = useStore(divisions)[question.key];
    if (!isDivisionQuestion(question) || !found) return null;
    if (found === "failed") {
        return (
            <p className="text-[13px] text-destructive">
                Could not load the zones. Check your connection.
            </p>
        );
    }
    const { theirs, own, placed } = found;
    return (
        <p className="break-words text-[13px] leading-snug">
            Seekers: <b>{theirs?.name ?? "in no zone"}</b>
            {placed && (
                <>
                    . You: <b>{own?.name ?? "in no zone"}</b>
                </>
            )}
            .
        </p>
    );
}

/** Without a room: for what did not count as asked when it was added, such as a
 *  thermometer, for which the seekers travel first. */
function AskedAlone({ questionKey }: { questionKey: number }) {
    const [last] = useStore(originals)(questionKey);
    const todo = useStore(draws).get(last?.key ?? NaN)?.todo;
    const travels =
        useStore(questions).find((q) => q.key === questionKey)?.id ===
        "thermometer";
    return (
        <div className="flex flex-col gap-1 border-t border-border pt-1.5">
            <p className="text-[13px]">
                {todo
                    ? "Drawn at random. Tell the seekers, and set it up as they ask it."
                    : travels
                      ? "Your time starts when they arrive."
                      : "Your time is not running yet."}
            </p>
            <button
                type="button"
                className={actionClass}
                onClick={() => {
                    commitPinMove();
                    if (!markAsked(questionKey)) {
                        toast.error("Load the weather first.", {
                            toastId: "asked-alone",
                        });
                    }
                }}
            >
                <Timer className="size-4" aria-hidden />
                {travels ? "They have arrived" : "They asked it now"}
            </button>
        </div>
    );
}

export function HiderAnswerBox({ questionKey }: { questionKey: number }) {
    const state = useStore(hider);
    const hidden = useStore(hidesLocation);
    const list = useStore(questions);
    const answers = useStore(hiderAnswers);
    const radius = useStore(zoneRadius);
    const unit = useStore(hidingRadiusUnits);
    const inRoom = !!useStore(room);
    const ask = useStore(asks).find((a) => a.key === questionKey);
    const clock = useStore(gameClock);
    /** Replies are kept, on this phone alone too. */
    const inGame = inRoom || !!clock;
    const told = useStore(replies).find(
        (r) => r.key === questionKey && isSentReply(r.key),
    );
    const now = useStore(second) || gameNow();
    const stopped = !!useStore(standstill);
    const holdTaps = !!useStore(holdPicks)[questionKey];
    useStore(changing);
    const correcting = !!told && isChanging(questionKey);
    const undo = useReplyUndo(questionKey);
    const records = [`q:reply-${questionKey}`, `q:${questionKey}`];
    const delivery = useDelivery(...records);
    const sending = useSending("reply", questionKey);
    const arrived = delivery === "sent" && !sending;
    const newest = useStore(asks).at(-1)?.key === questionKey;
    const notSent = !sending && (
        <NotSent keys={records}>
            {newest && <Arrival what="reply" askKey={questionKey} />}
        </NotSent>
    );

    const question = list.find((q) => q.key === questionKey);
    if (!state.enabled || !question) return null;

    const box =
        "flex flex-col gap-1.5 rounded-md border-2 border-primary p-2 text-[15px]";
    const top = "flex flex-wrap items-center gap-2";
    const buttons = "flex max-w-full flex-auto flex-wrap gap-2";
    const sent = state.sent[questionKey];

    const current = !!sent && isSentCurrent(question, state);
    // In a game, "sent" means that the question holds an answer
    const holds = !inGame || currentAnswerId(question) !== null;

    // An answer the seekers don't have yet, and why it is so, narrow the place
    // down. What they have stands on the question itself; a veto tells nothing
    if (hidden && !(inGame && told && told.outcome !== "answered")) {
        if (currentAnswerId(question) !== null) return null;
        return (
            <div className={box}>
                {inGame && ask && stageOf(question) === "submitted" && (
                    <OpenHead ask={ask} clock={clock} now={now} />
                )}
                <div className="flex items-center gap-2">
                    <p className="min-w-0 flex-1">
                        Your answer is hidden, like your location.
                    </p>
                    <button
                        type="button"
                        className={cn(actionClass, "shrink-0")}
                        onClick={() => locationHidden.set(false)}
                    >
                        Show both
                    </button>
                </div>
            </div>
        );
    }

    // Not confirmed yet, so neither sent by me nor by another hider
    if (inRoom && told?.entered) {
        return (
            <div className={box}>
                <Entered question={question} told={told} />
                {notSent}
                <CardsLine askKey={questionKey} />
            </div>
        );
    }

    if (
        inGame &&
        told &&
        !correcting &&
        (told.outcome !== "answered" ||
            // Without a patch my own answer is about to be on the question
            (currentAnswerId(question) === null && (!!told.patch || !sent)))
    ) {
        return (
            <div className={box}>
                <Replied told={told} mine={!!sent} now={now} />
                {notSent}
                <CardsLine askKey={questionKey} />
            </div>
        );
    }

    const open = inGame && stageOf(question) === "submitted";
    const head = open && ask && <OpenHead ask={ask} clock={clock} now={now} />;
    const unasked =
        !inRoom && stageOf(question) === "draft" && isAskedAlone(now);
    const actions = unasked ? (
        <AskedAlone questionKey={questionKey} />
    ) : (
        <ReplyActions askKey={questionKey} />
    );
    const short = open && !told && <TooShort question={question} />;
    // Alone nobody waits for this phone to show it
    const deadline = open && inRoom ? holdUntil(ask, clock, now) : null;

    if (sent && current && holds && !correcting) {
        return (
            <div className={box}>
                <div className={top}>
                    <Verdict
                        done={arrived}
                        heading={
                            arrived
                                ? `${inRoom ? "Sent" : "Answered"} ${new Date(
                                      sent.at,
                                  ).toLocaleTimeString([], {
                                      hour: "2-digit",
                                      minute: "2-digit",
                                  })}`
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
                                    attempt(() => changeSent(questionKey))
                                }
                            >
                                <Undo2 className="size-4" aria-hidden />
                                {told ? "Change" : "Undo"}
                            </button>
                        )}
                    </div>
                </div>
                <PinOffNote askKey={questionKey} />
                <DivisionNames question={question} />
                {notSent}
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
    if (inRoom && stageOf(question) === "answered" && !correcting) {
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
                {short}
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
    const running = !!runningEndgame(state);
    const when = then
        ? running
            ? "Asked in the endgame."
            : "Asked in the endgame, which has stopped."
        : asksInZone(question, state, radius, unit)
          ? "Asked from inside your zone."
          : running
            ? "Asked before the endgame."
            : "";
    // The answer stands right above, so its name is not said twice
    let reason = answer?.status === "ok" ? answer.reason : "";
    if (answer?.status === "ok" && reason.startsWith(`${answer.label} is `)) {
        reason = `It${reason.slice(answer.label.length)}`;
    }
    const spotMissing = basis === "spot" && !state.spot;
    const from =
        spotMissing || reason.toLowerCase().includes(`your ${basis}`)
            ? ""
            : `From your ${basis}.`;
    // Small, as the place the app picks is nearly always the right one
    const names = (
        <>
            <PinOffNote askKey={questionKey} />
            <DivisionNames question={question} />
        </>
    );
    const basisNote = (
        <p className="break-words text-[13px] tabular-nums leading-snug">
            {[when, from, reason].filter(Boolean).join(" ")}{" "}
            {canSwitch && (
                <button
                    type="button"
                    aria-label={`Use your ${otherBasis}`}
                    // Reaches up over the answer, clear of the buttons below
                    className="relative whitespace-nowrap rounded-sm text-muted-foreground underline underline-offset-2 after:absolute after:-inset-x-2 after:-bottom-1 after:-top-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => setBasis(question, otherBasis)}
                >
                    Use {otherBasis}
                </button>
            )}
        </p>
    );

    return (
        <div className={box} aria-busy={loading}>
            {head}
            {short}
            {correcting && (
                <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 break-words text-[13px]">
                        {inRoom ? "Sent" : "Answered"}: <b>{told.label}</b>. It
                        counts until you {inRoom ? "send" : "choose"} a new
                        answer.
                    </p>
                    <button
                        type="button"
                        className={cn(actionClass, "shrink-0")}
                        onClick={() => cancelChange(questionKey)}
                    >
                        Cancel
                    </button>
                </div>
            )}
            {sent && !current && !correcting && (
                <p className="text-[13px] font-semibold">
                    This question changed since you{" "}
                    {inRoom ? "sent" : "answered"} &quot;{sent.label}&quot;.
                    Check the new answer{inRoom && " and send it again"}.
                </p>
            )}

            {names}
            {!answer ? (
                <>
                    <p role="status">Working out your answer…</p>
                    {basisNote}
                </>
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
                                {inGame && " You can tap an answer below."}
                            </span>
                        </p>
                    </div>
                    {basisNote}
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
                    <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                        {!spotMissing && (
                            <button
                                type="button"
                                className={actionClass}
                                onClick={() => retryAnswer(questionKey)}
                            >
                                <RotateCw className="size-4" aria-hidden />
                                Retry
                            </button>
                        )}
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => panel.set("hider")}
                        >
                            {spotMissing ? "Set your spot" : "Hider settings"}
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
                    {basisNote}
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
                                correcting || currentAnswerId(question) === null
                                    ? primaryClass
                                    : actionClass,
                                "min-h-12 min-w-0 flex-1 px-2 py-1",
                            )}
                            disabled={loading || stopped}
                            onClick={() =>
                                attempt(() => sendAnswer(questionKey))
                            }
                        >
                            {inRoom ? (
                                <Send className="size-4 shrink-0" aria-hidden />
                            ) : (
                                <Check
                                    className="size-4 shrink-0"
                                    aria-hidden
                                />
                            )}
                            <span className="flex min-w-0 flex-col text-left leading-tight">
                                <span>
                                    {!inRoom
                                        ? "My answer"
                                        : deadline === null
                                          ? "Send to seekers"
                                          : "Send now"}
                                </span>
                                <span className="truncate text-[13px] font-normal">
                                    {answer.label}
                                </span>
                            </span>
                        </button>
                        {deadline !== null && (
                            <button
                                type="button"
                                className={cn(
                                    actionClass,
                                    "min-h-12 min-w-0 flex-[1.3] px-2 py-1",
                                )}
                                disabled={loading || stopped}
                                onClick={() =>
                                    attempt(() =>
                                        sendAnswer(questionKey, {
                                            atDeadline: true,
                                        }),
                                    )
                                }
                            >
                                <DeadlineLabel deadline={deadline} now={now} />
                            </button>
                        )}
                    </div>
                    {!correcting && (
                        <Mismatch
                            question={question}
                            answerId={answer.answerId}
                            label={answer.label}
                        />
                    )}
                </>
            )}

            {actions}
        </div>
    );
}

export default HiderAnswerBox;
