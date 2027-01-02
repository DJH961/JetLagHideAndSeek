import { useStore } from "@nanostores/react";
import { computed } from "nanostores";
import { useEffect, useMemo, useRef, useState } from "react";

import { TrickMark } from "@/components/curses/TrickMark";
import { askOrExplain, objectToBlock } from "@/components/game/AskSheet";
import { ThereActions } from "@/components/game/AskThere";
import { Countdown } from "@/components/game/Countdown";
import { DeleteQuestion, trashDraft } from "@/components/game/DeleteQuestion";
import { DieLine } from "@/components/game/DieLine";
import { EndgameFlag } from "@/components/game/EndgameFlag";
import { DrawnTodo, Instead, RandomizedFlag } from "@/components/game/Instead";
import { LateClock } from "@/components/game/LateClock";
import { Arrival, NotSent, useDelivery } from "@/components/game/NotSent";
import { ProofThumb } from "@/components/game/PlayedProof";
import { ProposePenalty } from "@/components/game/ProposePenalty";
import { RandomDraw } from "@/components/game/RandomDraw";
import { SendingBar } from "@/components/game/SendingBar";
import { isPlayed, PlayedStamp, PlayedWord } from "@/components/game/VetoStamp";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { HiderAnswerBox, OtherAnswers } from "@/components/HiderAnswerBox";
import {
    ChevronDown,
    ChevronUp,
    Copy,
    Eye,
    EyeOff,
    Lock,
    LockOpen,
    MapPin,
    MapPinOff,
    MoreHorizontal,
    Send,
    Trash2,
} from "@/components/icons";
import { PatternFill } from "@/components/PatternFill";
import { openRulebook } from "@/components/rulebook/Rulebook";
import { SendQuestionButton } from "@/components/SendQuestionButton";
import { questionIcon, SubjectTile } from "@/components/SubjectTile";
import { TYPE_ICONS } from "@/components/TypeIcon";
import {
    colorblindMode,
    focusedQuestion,
    panel,
    showQuestion,
} from "@/lib/appearance";
import {
    questions,
    triggerLocalRefresh,
    updateQuestionData,
} from "@/lib/context";
import {
    askWhen,
    problemOf,
    queuedText,
    stateOf,
    useAsked,
} from "@/lib/game/catalog";
import { specOf } from "@/lib/game/curseSpecs";
import {
    asks,
    blockedNow,
    curses,
    gameClock,
    gameNow,
    hold,
    houseRules,
    replies,
    second,
    solo,
    unqueue,
    waiting,
} from "@/lib/game/ledger";
import { deadlineOf, isRevealed, type Queue } from "@/lib/game/model";
import { asksThere } from "@/lib/game/pinCheck";
import { resting, stopForRest } from "@/lib/game/resting";
import { subjectOf } from "@/lib/game/rules";
import { useSending } from "@/lib/game/sending";
import { hider } from "@/lib/hider";
import { numbers } from "@/lib/numbering";
import { commitPinMove } from "@/lib/pinMove";
import {
    cancelQuestion,
    questionStatus,
    retryQuestion,
} from "@/lib/questionStatus";
import { patternInk, QUESTION_NAMES } from "@/lib/questionStyle";
import {
    arrived,
    copyDraft,
    dismissLost,
    overtaken,
    release,
    restoreLost,
    touches,
} from "@/lib/share/drafting";
import { stageOf, visibleTo } from "@/lib/share/gameRoom";
import { askForSeekers, room } from "@/lib/share/roomSession";
import { useQuestionStyle } from "@/lib/useQuestionStyle";
import { cn } from "@/lib/utils";
import { hasPin } from "@/maps/customZones";
import { isLineQuestion } from "@/maps/lines";
import type { Question } from "@/maps/schema";

import { Disc } from "./Disc";
import { Held } from "./Held";
import {
    awayDrafts,
    busyWith,
    clashText,
    lookAt,
    lookAway,
    looking,
    makers,
    openCard,
    playerColor,
    putAway,
} from "./holding";
import { PinText } from "./PinText";
import { BUTTON, useEdition } from "./shared";

/** A dot after each mark, as between the other words of the line. */
const MARKS_BEFORE = "[&>span]:after:content-['_·']";

// A draft another seeker adds must neither open nor close a card here
arrived.listen((added) => {
    if (!added || openCard.get() !== undefined) return;
    const mine = questions.get().findLast((q) => q.key !== added.key);
    openCard.set(mine?.key ?? null);
});

/** One of the actions: small and quiet, but a finger may land a bit above. */
const FOOTER_BUTTON =
    "relative inline-flex h-9 flex-auto items-center justify-center gap-1 whitespace-nowrap rounded-md px-0.5 text-xs text-muted-foreground before:absolute before:inset-x-0 before:-top-1.5 before:bottom-0 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:font-semibold aria-pressed:text-foreground max-[359px]:gap-0.5 [&>svg]:size-3.5 [&>svg]:shrink-0";

/** One slim row. Where it gets tight, `Words` are short and all is smaller. */
const FOOTER =
    "flex flex-wrap items-center px-1 max-[359px]:[&_[data-long]]:hidden max-[359px]:[&_[data-short]]:inline max-[359px]:[&:has(>:nth-child(6))>button]:text-[11px] max-[359px]:[&:has(>:nth-child(6))_svg]:size-3 max-[419px]:[&:has(>:nth-child(6))_[data-long]]:hidden max-[419px]:[&:has(>:nth-child(6))_[data-short]]:inline";

/** The name of an action, and what is left of it beside its icon. */
const Words = ({ long, short }: { long: string; short: string }) => (
    <>
        <span data-long>{long}</span>
        <span data-short className="hidden">
            {short}
        </span>
    </>
);

const sentAt = (question: Question | undefined, start: number | undefined) => {
    const asked = (question?.data as { submittedAt?: number })?.submittedAt;
    if (asked === undefined) return "";
    // Later than asked if there was no connection
    const at = start && Number.isFinite(start) ? start : asked;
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
    const rules = useStore(houseRules);
    const hiding = useStore(hider).enabled;
    const effect = rules.noCards === true ? " No cards for the hiders." : "";
    if (!late) return null;
    return (
        <>
            <p className="text-[13px]">Time is up.{effect}</p>
            {/* Hiders have it beside their answer */}
            {!hiding && <LateClock askKey={askKey} />}
        </>
    );
};

/** Sends a draft, or lets it wait until asking is allowed. */
export const DraftActions = ({
    question,
    photo,
    problem: given = null,
    lineMissing,
    start,
}: {
    /** The map question, or */
    question?: Question;
    /** the photo question. */
    photo?: Required<Queue>;
    /** Why it cannot be sent in this game. */
    problem?: string | null;
    lineMissing?: boolean;
    /** Only the start of a thermometer goes out. */
    start?: boolean;
}) => {
    const wish: Queue = photo ?? { key: question!.key };
    const { key } = wish;
    const now = useStore(second) || gameNow();
    const game = useAsked();
    useStore(gameClock);
    useStore(hold);
    const blocked = blockedNow(now, key);
    const list = useStore(waiting);
    const place = list.findIndex((w) => w.key === key);
    const there = useStore(asksThere).includes(key);
    const others = useStore(touches);
    /** Another seeker is at it: the next tap sends all the same. */
    const busy = busyWith(others, key);
    const [anyway, setAnyway] = useState(false);
    useEffect(() => {
        if (!busy) setAnyway(false);
    }, [busy]);
    const state = stateOf(
        photo ? photo.photo.subject : subjectOf(question!),
        game,
    );
    const $numbers = useStore(numbers);
    const chosen = useEdition();
    useStore(houseRules);
    const data = question?.data as any;
    const wanted =
        question?.id === "radius"
            ? { value: data.radius, unit: data.unit }
            : question?.id === "thermometer"
              ? data.distance
              : undefined;
    const problem = wanted
        ? problemOf(question!.id as "radius" | "thermometer", wanted, chosen)
        : given;
    const number =
        blocked?.why === "waiting" ? ($numbers.get(blocked.key) ?? 0) : 0;

    if (there && place < 0 && !state.blocked) {
        return <ThereActions askKey={key} onAsk={() => askOrExplain(wish)} />;
    }
    if (place > 0 && !state.blocked) {
        return (
            <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 text-[15px] font-semibold">
                    Waiting, number {place + 1} in line
                </p>
                <button
                    type="button"
                    className={cn(actionClass, "shrink-0 font-normal")}
                    onClick={() => unqueue(key)}
                >
                    Do not ask
                </button>
            </div>
        );
    }
    if (place === 0 && !state.blocked) {
        return (
            <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 text-[15px] font-semibold tabular-nums">
                    {start
                        ? queuedText(blocked, now, number).replace(
                              "Asked",
                              "Start sent",
                          )
                        : queuedText(blocked, now, number)}
                </p>
                {blocked && blocked.why !== "found" && (
                    <button
                        type="button"
                        className={cn(actionClass, "shrink-0 font-normal")}
                        onClick={() => objectToBlock(wish)}
                    >
                        Problem?
                    </button>
                )}
                <button
                    type="button"
                    className={cn(actionClass, "shrink-0 font-normal")}
                    onClick={() => unqueue(key)}
                >
                    Do not ask
                </button>
            </div>
        );
    }
    return (
        <>
            <WhenAsking />
            {!state.blocked && state.times > 0 && (
                <p className="text-[13px]">
                    Asked before: the hiders draw {state.cost} times.
                </p>
            )}
            <button
                type="button"
                className={primaryClass}
                disabled={
                    lineMissing ||
                    !!problem ||
                    state.blocked ||
                    blocked?.why === "found"
                }
                onClick={() => {
                    if (busy && !anyway) return setAnyway(true);
                    setAnyway(false);
                    askOrExplain(wish);
                }}
            >
                {!blocked && !state.blocked && !problem && !lineMissing && (
                    <Send aria-hidden className="size-4 shrink-0" />
                )}
                {state.blocked
                    ? state.curse
                        ? `Cursed off: ${state.curse}`
                        : state.status === "asked"
                          ? "Asked already, the others come first"
                          : CLOSED_TEXT.veto
                    : busy && anyway
                      ? `${busy} is still changing it. Send anyway?`
                      : lineMissing
                        ? question?.id === "weather"
                            ? "Waiting for the weather"
                            : "Choose your line below"
                        : (problem ??
                          (blocked
                              ? start
                                  ? askWhen(blocked, number).replace(
                                        /^Ask/,
                                        "Send start point",
                                    )
                                  : askWhen(blocked, number)
                              : start
                                ? "Send start point"
                                : "Send to hiders"))}
            </button>
        </>
    );
};

/** What a curse asks of the seekers at the very moment they ask. */
export const WhenAsking = () => {
    const list = useStore(curses).filter((c) => c.liftedAt === undefined);
    return list.map((curse) => {
        const text = specOf(curse.card).whenAsking;
        return (
            text && (
                <p key={curse.id} className="text-[13px] font-semibold">
                    {curse.name}: {text}
                </p>
            )
        );
    });
};

/** A part of the question which can be changed by tapping it. */
export interface Picker {
    label: string;
    /** What another seeker sees me holding. */
    control?: string;
    /** Shown after the label. */
    extra?: React.ReactNode;
    /** Shown before the label. */
    icon?: React.ReactNode;
    /** Call `close` when done. */
    content: (close: () => void) => React.ReactNode;
}

/** Whose draft it is, in the colour of that seeker everywhere. */
export const Maker = ({ name }: { name: string }) => (
    <span
        className="inline-block max-w-full truncate rounded px-1.5 align-bottom text-xs font-semibold text-white"
        style={{ backgroundColor: playerColor(name) }}
    >
        {name}
    </span>
);

export const QuestionCard = ({
    children,
    questionKey,
    type,
    pickers,
    sub,
    location,
    answer,
    className,
    locked,
    hidden,
    setLocked,
    setHidden,
    twoSteps,
    running,
}: {
    /** A thermometer which is sent as start and end. */
    twoSteps?: boolean;
    /** Once its start was sent: the rest of it. */
    running?: React.ReactNode;
    children: React.ReactNode;
    questionKey: number;
    type: Question["id"];
    /** What is asked, in the order read. */
    pickers: Picker[];
    sub?: string;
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
    const seekersGone = useStore(solo)?.absent === "seekers";
    const [picking, setPicking] = useState<number | null>(null);
    const [highlighted, setHighlighted] = useState(false);
    const [closedAlone, setClosedAlone] = useState(false);
    const [more, setMore] = useState(false);
    const root = useRef<HTMLElement>(null);
    const clash = useStore(overtaken).find((x) => x.key === questionKey);
    const maker = useStore(makers)[questionKey];
    const isLooking = useStore(looking) === questionKey;
    const inFocus = useStore(focusedQuestion) === questionKey;
    const away = useStore(awayDrafts).has(questionKey);
    const controlOf = (i: number) => pickers[i]?.control ?? "distance";
    // Closing a picker, also by leaving the card, frees it for the others
    useEffect(() => {
        if (picking === null) return;
        const control = controlOf(picking);
        return () => release(questionKey, control);
    }, [picking]);
    const closed = useClosed(questionKey);

    const number = useStore(numbers).get(questionKey) ?? 0;
    const style = useQuestionStyle(type, questionKey);
    const question = $questions.find((q) => q.key === questionKey);
    /** Only the pin; an ignored question does not count on the map at all. */
    const pinHidden = !!question?.data.pinHidden;
    const stage = inRoom && question ? stageOf(question) : null;
    const delivery = useDelivery(`q:${questionKey}`);
    const sending = useSending("ask", questionKey);
    const start = useStore(asks).find((a) => a.key === questionKey)?.start;
    const sendingBar = (
        <>
            <SendingBar what="ask" askKey={questionKey} />
            <SendingBar what="reply" askKey={questionKey} />
        </>
    );
    /** A hider writes this one for seekers who can't use the app. */
    const forSeekers =
        inRoom && $hider.enabled && seekersGone && stage === "draft";
    const hiding = inRoom && $hider.enabled && !forSeekers;
    const lineMissing =
        !!question &&
        (question.id === "weather"
            ? !question.data.field
            : isLineQuestion(question) && !(question.data as any).line);
    /** In a room, only drafts of seekers can still be changed. */
    const fixed = hiding || (stage !== null && stage !== "draft");
    const rest = useStore(resting);
    const isLocked = locked || fixed || rest;
    /** The pin alone can be locked as long as it could be moved at all. */
    const canLockPin =
        !!question &&
        !hiding &&
        !fixed &&
        !locked &&
        !running &&
        hasPin(question);
    const pinLocked = canLockPin && !!question.data.pinLocked;
    /** In a room the location goes beside what is asked, to save height. */
    const beside = inRoom && type !== "thermometer";
    const newest = $questions.findLast(
        (q) => !hiding || seekersGone || visibleTo("hider", q),
    )?.key;
    const by = !hiding && stage === "draft" && maker ? maker : null;
    // Another seeker's draft opens only when I ask for it. Cards outside the
    // list, as in the tutorial, open and close on their own
    const collapsed = number
        ? ($openCard === undefined && !by ? newest : $openCard) !== questionKey
        : closedAlone;

    // The pin on the map and the card's controls follow `drag`
    useEffect(() => {
        if (fixed && !locked) setLocked(true);
    }, [fixed, locked]);

    // Of another seeker's draft the map shows as much as the card does: all of
    // it while the card is open, else the faint view
    const wasOpen = useRef(false);
    const wasInFocus = useRef(false);
    useEffect(() => {
        const [opened, focused] = [wasOpen.current, wasInFocus.current];
        wasOpen.current = !collapsed;
        wasInFocus.current = inFocus;
        if (!by) return;
        if (opened && collapsed) lookAway(questionKey);
        else if (focused && !inFocus && !collapsed) openCard.set(null);
    }, [by, collapsed, inFocus]);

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
        if (by && close) lookAway(questionKey);
        else if (by) {
            putAway(questionKey, false);
            showQuestion(questionKey, "questions");
        }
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
                // Other cards close at the same time, which moves this one
                later = setTimeout(scrollHere, 400);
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

    const title = QUESTION_NAMES[type];
    const frame = cn(
        "relative mx-2 scroll-mt-2 overflow-hidden rounded-md border border-border bg-card text-left text-foreground",
        highlighted && "ring-2 ring-ring",
        className,
    );
    const band = { backgroundColor: style.fill, color: style.ink };
    const icon = question ? questionIcon(question) : TYPE_ICONS[type];
    const showOnMap = () => {
        if (by) {
            putAway(questionKey, false);
            openCard.set(questionKey);
        }
        showQuestion(questionKey, "map");
    };
    const flags = [
        hidden
            ? "Ignored"
            : by && away
              ? "Off your map"
              : pinHidden && "Pin hidden",
        locked && !fixed ? "Locked" : pinLocked && "Pin locked",
    ].filter(Boolean);
    /** The small line below the title. */
    const stateText = [
        sub,
        colorblind && `${style.name} pin`,
        ...flags,
        stage === "draft" && (running ? "Traveling" : "Draft"),
        !inRoom && answer === null && "Not answered",
    ]
        .filter(Boolean)
        .join(" · ");
    const line = pickers.map((x) => x.label).join(" ");
    /** Only to see it: nothing on the card can be changed until asked for. */
    const looksOnly = !!by && isLooking;
    const inFull = !collapsed;
    const eye = by && (
        <button
            type="button"
            aria-pressed={inFull}
            aria-label={`See all of ${by}'s draft`}
            className={cn(
                "flex size-11 shrink-0 items-center justify-center self-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current",
                inFull &&
                    "border-2 border-foreground bg-background text-foreground",
            )}
            onClick={() => {
                if (inFull) return toggle(true);
                setMore(false);
                lookAt(questionKey);
            }}
        >
            <Eye aria-hidden className="size-5" />
        </button>
    );
    const open = picking === null ? undefined : pickers[picking];
    const draft = inRoom && !hiding && stage === "draft" && !running;
    const trash = draft && (
        <button
            type="button"
            aria-label={`Delete draft ${number || ""}`.trim()}
            onClick={() => stopForRest() || trashDraft(questionKey)}
            className="flex size-11 max-[359px]:w-8 shrink-0 items-center justify-center self-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
        >
            <Trash2 aria-hidden className="size-5" />
        </button>
    );

    const copy = draft && !forSeekers && (
        <button
            type="button"
            className={FOOTER_BUTTON}
            onClick={() => {
                if (stopForRest()) return;
                const key = copyDraft(questionKey);
                if (key === null) return;
                setMore(false);
                openCard.set(key);
                showQuestion(key, "questions");
            }}
        >
            <Copy aria-hidden className="size-4" />
            Copy
        </button>
    );
    /** Off my own map, which the others do not notice; unlike "Ignore". */
    const hideMine = by && (
        <button
            type="button"
            aria-label={away ? "Show" : "Hide for me"}
            className={FOOTER_BUTTON}
            onClick={() => {
                putAway(questionKey, !away);
                setMore(false);
            }}
        >
            {away ? (
                <Eye aria-hidden className="size-4" />
            ) : (
                <EyeOff aria-hidden className="size-4" />
            )}
            <Words
                long={away ? "Show" : "Hide for me"}
                short={away ? "Show" : "Hide"}
            />
        </button>
    );

    const dots = (
        <button
            type="button"
            aria-expanded={more}
            aria-label={`More actions for question ${number}`}
            onClick={() => setMore(!more)}
            className={cn(
                "flex size-11 max-[359px]:w-8 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current",
                more && "bg-background text-foreground",
            )}
        >
            <MoreHorizontal
                aria-hidden
                className={cn(
                    "size-5 transition-transform duration-200 motion-reduce:transition-none",
                    more && "rotate-90",
                )}
            />
        </button>
    );

    /** A row below the card, or in a room behind the "More" button. */
    const actions = (
        <div className={cn(FOOTER, !inRoom && "border-t border-border")}>
            {!hiding && !forSeekers && (
                <SendQuestionButton
                    questionKey={questionKey}
                    className={FOOTER_BUTTON}
                />
            )}
            {/* In a room submitting locks; an earlier lock can still be undone.
                Alone this one lock is enough, but a locked pin comes first */}
            {!hiding &&
                !running &&
                (inRoom ? locked && !fixed : !pinLocked) && (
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
            {/* Never both at once, so the lock keeps its place */}
            {canLockPin && (inRoom || pinLocked) && (
                <button
                    type="button"
                    aria-label={pinLocked ? "Unlock pin" : "Lock pin"}
                    className={FOOTER_BUTTON}
                    onClick={() =>
                        updateQuestionData(questionKey, {
                            pinLocked: !pinLocked,
                        })
                    }
                >
                    {pinLocked ? (
                        <LockOpen aria-hidden className="size-4" />
                    ) : (
                        <Lock aria-hidden className="size-4" />
                    )}
                    <Words
                        long={pinLocked ? "Unlock pin" : "Lock pin"}
                        short={pinLocked ? "Unlock" : "Lock"}
                    />
                </button>
            )}
            {copy}
            {hideMine || (
                <button
                    type="button"
                    aria-label={pinHidden ? "Show pin" : "Hide pin"}
                    disabled={hidden}
                    className={cn(FOOTER_BUTTON, "disabled:opacity-50")}
                    onClick={() =>
                        updateQuestionData(questionKey, {
                            pinHidden: !pinHidden,
                        })
                    }
                >
                    {pinHidden ? (
                        <MapPin aria-hidden className="size-4" />
                    ) : (
                        <MapPinOff aria-hidden className="size-4" />
                    )}
                    <Words
                        long={pinHidden ? "Show pin" : "Hide pin"}
                        short="Pin"
                    />
                </button>
            )}
            <button
                type="button"
                aria-pressed={hidden}
                className={FOOTER_BUTTON}
                onClick={() => setHidden(!hidden)}
            >
                {hidden ? (
                    <Eye aria-hidden className="size-4" />
                ) : (
                    <EyeOff aria-hidden className="size-4" />
                )}
                {hidden ? "Include" : "Ignore"}
            </button>
            {question &&
                number > 0 &&
                (stageOf(question) === "answered" || closed === "cannot") && (
                    <ProposePenalty
                        askKey={questionKey}
                        reason={`Question ${number}: ${title}`}
                        className={FOOTER_BUTTON}
                    />
                )}
            {/* Deleting a vetoed question makes it askable again, so without a
                room to agree in it stays */}
            {!draft && !running && (inRoom || closed !== "veto") && (
                <DeleteQuestion
                    questionKey={questionKey}
                    name={`question ${number || ""}`.trim()}
                    className={FOOTER_BUTTON}
                />
            )}
        </div>
    );

    /** In a room a detail, small under what is asked; alone it is in the box
        of the pin's controls. */
    const at = question?.data as any;
    const pinPlace = inRoom && question && hasPin(question) && (
        <p className="flex flex-wrap gap-x-2 text-xs leading-tight">
            {question.id === "thermometer" ? (
                <>
                    <PinText
                        at={{ lat: at.latA, lng: at.lngA }}
                        label="Start"
                    />
                    {/* Under way the end is where the seekers are */}
                    {!running && (
                        <PinText
                            at={{ lat: at.latB, lng: at.lngB }}
                            label="End"
                        />
                    )}
                </>
            ) : (
                <PinText at={at} />
            )}
        </p>
    );

    if (collapsed) {
        return (
            <section ref={root} className={cn(frame, "my-1")}>
                <div className="relative flex items-stretch">
                    {sendingBar}
                    <button
                        type="button"
                        onClick={showOnMap}
                        aria-label={`Show question ${number} on the map`}
                        className="flex min-h-11 items-center px-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                        <Disc number={number} kind={type} of={questionKey} />
                    </button>
                    <button
                        type="button"
                        aria-expanded={false}
                        onClick={() => toggle(false)}
                        className="flex min-h-11 min-w-0 flex-1 items-center gap-2 pr-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                        <SubjectTile
                            kind={type}
                            of={questionKey}
                            icon={icon}
                            className="size-[34px]"
                        />
                        <span className="min-w-0 flex-1 break-words">
                            <span className="block text-[13px] font-semibold">
                                {title}: {line}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                                <span className={MARKS_BEFORE}>
                                    <EndgameFlag askKey={questionKey} />
                                    <RandomizedFlag askKey={questionKey} />
                                </span>
                                {isPlayed(closed) && (
                                    <PlayedWord outcome={closed} />
                                )}
                                {by && (
                                    <>
                                        <Maker name={by} />{" "}
                                    </>
                                )}
                                {isPlayed(closed) &&
                                    (flags.length > 0 || colorblind) &&
                                    " · "}
                                {[
                                    closed
                                        ? isPlayed(closed)
                                            ? ""
                                            : CLOSED_TEXT[closed]
                                        : stage === "draft"
                                          ? running
                                              ? "Traveling, send the end"
                                              : "Draft"
                                          : stage === "submitted"
                                            ? delivery === "unsent"
                                                ? "Not sent yet, no connection"
                                                : "Waiting for answer"
                                            : (answer ?? "Not answered"),
                                    colorblind && `${style.name} pin`,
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
                    {eye}
                    {by ? dots : trash}
                </div>
                {by && more && (
                    <div className={cn(FOOTER, "border-t border-border")}>
                        {hideMine}
                        {copy}
                        {draft && (
                            <button
                                type="button"
                                className={FOOTER_BUTTON}
                                onClick={() =>
                                    stopForRest() || trashDraft(questionKey)
                                }
                            >
                                <Trash2 aria-hidden className="size-4" />
                                Delete
                            </button>
                        )}
                    </div>
                )}
            </section>
        );
    }

    return (
        <section ref={root} className={cn(frame, "my-1.5")}>
            <div className={cn("relative", !fixed && "pb-0.5")} style={band}>
                <PatternFill pattern={style.pattern} ink={patternInk(style)} />
                {sendingBar}
                <div className="relative flex items-center gap-1 px-1 py-0.5">
                    <button
                        type="button"
                        onClick={showOnMap}
                        aria-label={`Show question ${number} on the map`}
                        className="flex size-11 max-[359px]:w-9 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
                    >
                        <Disc number={number} kind={type} of={questionKey} />
                    </button>
                    {/* The rule is looked up rarely, so it has no sign of its own */}
                    <button
                        type="button"
                        title="Rule"
                        aria-label={`Rule: ${title}`}
                        onClick={() => openRulebook(type)}
                        className="relative mr-1 shrink-0 rounded-md before:absolute before:-inset-y-1.5 before:inset-x-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
                    >
                        <SubjectTile
                            kind={type}
                            of={questionKey}
                            icon={icon}
                            onBand
                            className="size-[34px]"
                        />
                    </button>
                    <div className="min-w-0 flex-1 py-1">
                        <h2 className="break-words font-show text-[14px] leading-tight max-[359px]:text-[13px]">
                            {title}
                        </h2>
                        {/* What can't be changed needs no buttons */}
                        {(fixed || running) && (
                            <p className="break-words text-[15px] font-semibold leading-tight">
                                {line}
                            </p>
                        )}
                        <p className="break-words text-xs tabular-nums">
                            <span className={stateText ? MARKS_BEFORE : ""}>
                                <EndgameFlag askKey={questionKey} />
                                <RandomizedFlag askKey={questionKey} />
                            </span>
                            {stateText}
                        </p>
                        {(fixed || running) && pinPlace}
                        {by && <Maker name={by} />}
                        {!hiding && stage === "submitted" && !closed && (
                            <Countdown
                                askKey={questionKey}
                                className="text-inherit"
                            />
                        )}
                    </div>
                    {eye}
                    {!looksOnly && trash}
                    {inRoom && !looksOnly && dots}
                    <button
                        type="button"
                        aria-expanded
                        aria-label={`Collapse question ${number}`}
                        onClick={() => toggle(true)}
                        className="flex size-10 max-[359px]:w-8 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
                    >
                        <ChevronUp aria-hidden className="size-5" />
                    </button>
                </div>
                {/* Unfolds from under the dots */}
                {inRoom && (
                    <div
                        className={cn(
                            "relative grid transition-[grid-template-rows,visibility] duration-200 ease-out motion-reduce:transition-none",
                            more
                                ? "visible grid-rows-[1fr]"
                                : "invisible grid-rows-[0fr]",
                        )}
                    >
                        <div className="overflow-hidden">
                            <div
                                className={cn(
                                    "origin-top-right border-y border-border bg-background text-foreground transition duration-200 motion-reduce:transition-none",
                                    more
                                        ? "scale-100 opacity-100"
                                        : "scale-75 opacity-0",
                                )}
                            >
                                {actions}
                            </div>
                        </div>
                    </div>
                )}
                {!fixed && !running && (
                    <div className={beside ? "flex items-center" : undefined}>
                        <div
                            className={cn(
                                "relative flex flex-wrap gap-x-3 px-2",
                                beside && "min-w-0 flex-1 pr-0",
                            )}
                        >
                            {pickers.map((picker, i) => (
                                <Held
                                    key={i}
                                    questionKey={questionKey}
                                    control={controlOf(i)}
                                    className="flex min-w-0"
                                >
                                    <button
                                        type="button"
                                        disabled={isLocked}
                                        aria-expanded={picking === i}
                                        onClick={() =>
                                            setPicking(picking === i ? null : i)
                                        }
                                        className={cn(
                                            "relative flex min-w-0 items-center gap-1 rounded-md text-left text-[15px] font-semibold before:absolute before:inset-x-0 before:-top-1 before:bottom-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current disabled:cursor-not-allowed",
                                            beside ? "min-h-8" : "min-h-10",
                                        )}
                                    >
                                        {picker.icon}
                                        <span className="min-w-0 break-words">
                                            {picker.label}
                                            {picker.extra}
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
                                </Held>
                            ))}
                            {beside && pinPlace && (
                                <div className="-mt-1.5 basis-full pb-1">
                                    {pinPlace}
                                </div>
                            )}
                        </div>
                        {beside && (
                            <Held
                                questionKey={questionKey}
                                control="pin"
                                className="shrink-0"
                            >
                                <fieldset disabled={rest} className="contents">
                                    {location}
                                </fieldset>
                            </Held>
                        )}
                    </div>
                )}
                {open && !isLocked && (
                    <Held
                        questionKey={questionKey}
                        control={controlOf(picking!)}
                        className="mb-1 border-y border-border bg-background p-2"
                    >
                        {open.content(() => setPicking(null))}
                    </Held>
                )}
                {!fixed && !beside && (
                    <Held questionKey={questionKey} control="pin">
                        <fieldset disabled={rest} className="contents">
                            {location}
                        </fieldset>
                    </Held>
                )}
            </div>

            {looksOnly && (
                <div className="flex items-center gap-2 border-b border-border px-2 py-1">
                    <p className="min-w-0 flex-1 text-[13px]">
                        Just looking, nothing changes for {by}.
                    </p>
                    <button
                        type="button"
                        className={cn(BUTTON, "shrink-0")}
                        onClick={() => looking.set(null)}
                    >
                        Edit it
                    </button>
                </div>
            )}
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
                {clash && !hiding && (
                    <div className="flex flex-wrap items-center gap-2 text-[13px]">
                        <p
                            role="status"
                            className="min-w-0 flex-1 font-semibold"
                        >
                            {clashText(clash.by, clash.fields)}
                        </p>
                        <button
                            type="button"
                            className={BUTTON}
                            onClick={() => restoreLost(questionKey)}
                        >
                            Use mine
                        </button>
                        <button
                            type="button"
                            className={BUTTON}
                            onClick={() => dismissLost(questionKey)}
                        >
                            Keep theirs
                        </button>
                    </div>
                )}
                {forSeekers && question && (
                    <button
                        type="button"
                        className={primaryClass}
                        disabled={lineMissing}
                        onClick={() => {
                            commitPinMove();
                            const now = questions
                                .get()
                                .find((q) => q.key === questionKey);
                            if (now) askForSeekers(now);
                        }}
                    >
                        <Send aria-hidden className="size-4 shrink-0" />
                        Ask for the seekers
                    </button>
                )}
                {stage === "draft" && <DrawnTodo askKey={questionKey} />}
                {!$hider.enabled &&
                    stage === "draft" &&
                    question &&
                    !looksOnly &&
                    (running || (
                        <DraftActions
                            question={question}
                            lineMissing={lineMissing}
                            start={twoSteps}
                        />
                    ))}
                {stage === "submitted" && !closed && (
                    <LateNote askKey={questionKey} />
                )}
                {closed === "cannot" && (
                    <p className="text-[15px] font-semibold">
                        {CLOSED_TEXT.cannot}. The map stays as it is.
                    </p>
                )}
                <TrickMark askKey={questionKey} />
                {isPlayed(closed) && question && (
                    <div className="flex items-center gap-2">
                        <div className="min-w-0 flex-1">
                            <PlayedStamp
                                askKey={questionKey}
                                outcome={closed}
                                subject={subjectOf(question)}
                            />
                        </div>
                        {!$hider.enabled && <ProofThumb askKey={questionKey} />}
                    </div>
                )}
                {question && <DieLine askKey={questionKey} />}
                {closed === "randomize" && question && (
                    <RandomDraw askKey={questionKey} />
                )}
                {!$hider.enabled && stage === "submitted" && !closed && (
                    <div className="flex items-center justify-between gap-2">
                        <p className="min-w-0 text-[15px] font-semibold">
                            {sending ? (
                                "Waiting for the hiders"
                            ) : (
                                <NotSent keys={[`q:${questionKey}`]}>
                                    Waiting for the hiders
                                    {sentAt(question, start)}
                                    <Arrival what="ask" askKey={questionKey} />
                                </NotSent>
                            )}
                        </p>
                        <DeleteQuestion
                            questionKey={questionKey}
                            name={`question ${number}`}
                            back
                            className={cn(actionClass, "shrink-0 font-normal")}
                        />
                    </div>
                )}
                {$hider.enabled && number > 0 && !forSeekers && (
                    <HiderAnswerBox questionKey={questionKey} />
                )}
                {$hider.enabled && number > 0 && !closed && !forSeekers ? (
                    <OtherAnswers questionKey={questionKey}>
                        {children}
                        <Instead askKey={questionKey} />
                    </OtherAnswers>
                ) : (
                    <>
                        {!closed && children}
                        <Instead askKey={questionKey} />
                    </>
                )}
            </div>

            {!inRoom && actions}
        </section>
    );
};
