/** What a curse shows on every phone: a pop-up once, then a line on top. */
import { useStore } from "@nanostores/react";
import { Ban, Check, ChevronRight, Skull, TriangleAlert, X } from "lucide-react";
import { type ReactNode,  useEffect, useState } from "react";

import { CardFace } from "@/components/game/CardCount";
import { noticeToast } from "@/components/game/NoticeToast";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { Note,  Sheet } from "@/components/share/parts";
import { hidingRadiusUnits } from "@/lib/context";
import { type Distance, formatDistance } from "@/lib/edition";
import {
    isSpent,
    nextForeseen,
    offType,
    questionsLeft,
    secrets,
    setSecret,
    zoneText,
} from "@/lib/game/curseEffects";
import {
    addProof,
    addSubject,
    canBeDone,
    CURSE_LIST,
    curseCard,
    curseLineOf,
    extend,
    fail,
    lift,
    markDone,
    notYet,
    onlyUnblocks,
    openCurses,
    openedCurse,
    popups,
    setAnswers,
} from "@/lib/game/curses";
import {
    answered,
    answerProblem,
    handedOver,
    shotsOf,
    shotsWanted,
    specOf,
} from "@/lib/game/curseSpecs";
import { asks, gameClock, gameNow, replies, second,sizeNow } from "@/lib/game/ledger";
import { guessUntil, shotState } from "@/lib/game/longShot";
import {
    type Curse,
    endOf,
    formatClock,
    isActive,
    isPaused,
    timeLeft,
} from "@/lib/game/model";
import { blockedBy } from "@/lib/game/passenger";
import { provesItself, tooEarly } from "@/lib/game/tooEarly";
import { hider } from "@/lib/hider";
import { QUESTION_LABELS } from "@/lib/questionStyle";
import { room, roomStatus } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";
import { zoneRadius } from "@/lib/zoneRadius";

import { AnswerFirst } from "./AnswerFirst";
import { FreezeLine } from "./Freeze";
import { LongShotStatus } from "./LongShot";
import { OnMap } from "./MapInfo";
import { FinePrint, HandOverFields } from "./parts";
import { PassengerStatus } from "./Passenger";
import { PlaceStatus, PlaceWatch } from "./Place";
import { ProofPicker } from "./ProofPicker";
import { QuestionSelect, SECRET } from "./QuestionSelect";
import { RulesIcon } from "./RulesIcon";
import { Captioned, Shots } from "./Shots";
import { CurseTools } from "./Tools";
import { TrapLine, TrapWatch } from "./Traps";
import { VacationStatus } from "./Vacation";
import { CurseWatch } from "./Watch";

/** Those still to be followed; none once the round is over. */
const useActive = () => {
    const all = useStore(openCurses);
    // What was asked and answered counts for some curses
    useStore(asks);
    useStore(replies);
    const clock = useStore(gameClock);
    const now = useStore(second) || gameNow();
    const pauses = clock?.pauses;
    const list =
        clock?.foundAt != null
            ? []
            : all.filter((c) => isActive(c, now, pauses) && !isSpent(c));
    return { list, now };
};

const OFF_NAMES = { ...QUESTION_LABELS, photo: "Photo" };

const Numbered = ({ curse }: { curse: Curse }) =>
    curse.number ? (
        <span className="mr-1.5 whitespace-nowrap rounded border border-current px-1 text-[13px]">
            No. {curse.number}
        </span>
    ) : null;

const timeText = (curse: Curse, now: number) => {
    if (curse.card === "spotty-memory") {
        const off = offType(curse);
        return `${OFF_NAMES[off]} off`;
    }
    if (curse.shot && shotState(curse, now) === "guessing") {
        const until = guessUntil(curse);
        return Number.isFinite(until) ? formatClock(until - now) : "Paused";
    }
    const left = questionsLeft(curse);
    if (left !== null) return `${left} of ${curse.questions} left`;
    if (curse.until === null) {
        return canBeDone(curse) ? "Until done" : "Until lifted";
    }
    const clock = gameClock.get();
    return isPaused(clock, now)
        ? "Paused"
        : formatClock(timeLeft(endOf(curse, clock?.pauses), now, clock));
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

/** One the hiders have to decide on, as the seekers say they are done. */
const useDone = (list: Curse[]) => {
    const hiding = useStore(hider).enabled;
    return hiding ? list.find((c) => c.doneAt) : undefined;
};

/**
 * What the line of the running curses says; null for no line. One the hiders
 * decide on has a banner of its own, beside which only a time is worth a line.
 */
const useLine = () => {
    const { list, now } = useActive();
    const done = useDone(list);
    const pauses = useStore(gameClock)?.pauses;
    if (list.length === 0) return null;
    const line = curseLineOf(
        list.filter((c) => c !== done),
        pauses,
    );
    if (done && line.lead?.until == null) return null;
    return { ...line, list, now };
};

/** How the running curses show: as a line, as a small mark, or not at all. */
export const useCurseLine = () => {
    const line = useLine();
    return line && (line.urgent.length ? "line" : "mark");
};

/** The running curses in one line, there until they end. A tap opens them. */
export const CurseLine = ({ className }: { className?: string }) => {
    const line = useLine();
    if (!line?.urgent.length) return null;
    const { urgent, lead, list, now } = line;
    const more = lead ? list.length - 1 : 0;
    return (
        <button
            type="button"
            className={cn(
                "flex h-11 min-w-0 items-center gap-2 bg-primary px-3 text-left text-[15px] text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                className,
            )}
            onClick={() =>
                openedCurse.set(list.length === 1 ? list[0].id : CURSE_LIST)
            }
        >
            <Skull aria-hidden className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate font-semibold">
                {lead ? lead.name : `${list.length} curses`}
            </span>
            {urgent.some((c) => c.blocks) && (
                <Ban
                    role="img"
                    aria-label="No questions"
                    className="size-4 shrink-0"
                />
            )}
            {lead?.until != null && (
                <span className="shrink-0 tabular-nums">
                    {timeText(lead, now)}
                </span>
            )}
            {more > 0 ? (
                <span className="shrink-0 text-[13px]">
                    +{more}
                    <span className="sr-only"> more</span>
                </span>
            ) : (
                <ChevronRight aria-hidden className="size-4 shrink-0" />
            )}
        </button>
    );
};

/** Curses for the rest of the round, once no other is on. */
export const CurseMark = ({ className }: { className?: string }) => {
    const { list } = useActive();
    if (list.length === 0) return null;
    return (
        <button
            type="button"
            aria-label={`On for the round: ${list.map((c) => c.name).join(", ")}`}
            className={cn(
                "flex h-9 min-w-11 shrink-0 items-center justify-center gap-1 px-3 text-[13px] tabular-nums text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                className,
            )}
            onClick={() =>
                openedCurse.set(list.length === 1 ? list[0].id : CURSE_LIST)
            }
        >
            <Skull aria-hidden className="size-4 shrink-0" />
            {list.length > 1 && list.length}
        </button>
    );
};

/** On top: the seekers' time traps, and what the curses have to say. */
export const CurseBanner = () => (
    <>
        <FreezeLine />
        <TrapLine />
        <DoneBanner />
    </>
);

/** For hiders: the seekers say they are done. Without a clock also the line. */
const DoneBanner = () => {
    const { list } = useActive();
    const clock = useStore(gameClock);
    const done = useDone(list);
    const shown = useCurseLine();
    // With a clock they are beside it, see `GameStrip.tsx`
    const line = clock ? null : shown === "line" ? (
        <CurseLine className="relative z-[1040] w-full shrink-0" />
    ) : shown === "mark" ? (
        <CurseMark className="relative z-[1040] w-full border-b bg-card" />
    ) : null;
    if (!done) return line;
    return (
        <>
            {line}
            <div className="relative z-[1040] shrink-0 border-b-2 border-primary bg-card text-card-foreground">
                <div className="mx-auto flex w-full max-w-2xl items-center gap-2 px-3">
                    <button
                        type="button"
                        className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        onClick={() => openedCurse.set(done.id)}
                    >
                        <Skull aria-hidden className="size-5 shrink-0" />
                        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">
                            <Numbered curse={done} />
                            {done.name}
                            {done.blocks && (
                                <span className="sr-only">, no questions</span>
                            )}
                        </span>
                        <span className="shrink-0 text-[15px]">Done?</span>
                    </button>
                    <Answer curse={done} />
                    {list.length > 1 && (
                        <button
                            type="button"
                            aria-label={`All ${list.length} curses`}
                            className={cn(actionClass, small, "min-w-11")}
                            onClick={() => openedCurse.set(CURSE_LIST)}
                        >
                            {list.length - 1} more
                        </button>
                    )}
                </div>
            </div>
        </>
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
    <div className="flex items-start gap-1">
        {curse && (
            <CardFace
                icon={Skull}
                name={curse.number && `No. ${curse.number}`}
                className="mr-2 h-[84px] w-[60px] p-1"
            />
        )}
        <h2 className="min-w-0 flex-1 self-center break-words text-[22px] font-bold leading-tight">
            {title}
        </h2>
        <RulesIcon section="curses" />
        <button
            type="button"
            aria-label="Close"
            className="-mr-2 -mt-2 flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={onClose}
        >
            <X aria-hidden className="size-5" />
        </button>
    </div>
);

/** What a curse such as Tiny Home changes for the seekers. */
const ZoneChange = ({ curse }: { curse: Curse }) => {
    const { list } = useActive();
    const factor = curse.zoneFactor;
    const others = list.filter(
        (c) => c.id !== curse.id && (c.zoneFactor ?? 1) !== 1,
    ).length;
    const radius = useStore(zoneRadius);
    const unit = useStore(hidingRadiusUnits);
    if (!factor || factor === 1) return null;
    return (
        <p className="rounded-md border-2 border-primary px-2 py-1 text-[17px] font-semibold">
            {zoneText(
                factor,
                others,
                formatDistance({
                    value: +radius.toFixed(3),
                    unit: unit as Distance["unit"],
                }),
            )}
        </p>
    );
};

const Values = ({ rows }: { rows: ReturnType<typeof handedOver> }) => (
    <dl className="flex flex-col text-[17px]">
        {rows.map(({ id, label, value }) => (
            <div key={id} className="flex flex-wrap gap-x-2">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="min-w-0 break-words font-semibold">{value}</dd>
            </div>
        ))}
    </dl>
);

/** What the seekers can say, or the question whether they mean it. */
const SeekerButtons = ({
    ask,
    yes,
    onBack,
    onYes,
    children,
}: {
    ask: string | null;
    yes: string;
    onBack: () => void;
    onYes: () => void;
    children: ReactNode;
}) => (
    <>
        {ask && (
            <p role="alert" className="text-[17px] font-semibold">
                {ask}
            </p>
        )}
        <div className="flex gap-2 empty:hidden [&>button]:min-w-0 [&>button]:flex-1">
            {ask ? (
                <>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={onBack}
                    >
                        Back
                    </button>
                    <button
                        type="button"
                        className={primaryClass}
                        onClick={onYes}
                    >
                        {yes}
                    </button>
                </>
            ) : (
                children
            )}
        </div>
    </>
);

const Details = ({
    curse,
    now,
    hiding,
    fresh,
    onClose,
}: {
    curse: Curse;
    now: number;
    hiding: boolean;
    /** It has just arrived, maybe along with an answer. */
    fresh: boolean;
    onClose: () => void;
}) => {
    const [asking, setAsking] = useState<"fail" | "early" | null>(null);
    const [sent, setSent] = useState(false);
    const offline = useStore(roomStatus).state === "offline";
    const inRoom = !!useStore(room);
    const done = canBeDone(curse);
    // Long enough to read "Sent"
    useEffect(() => {
        if (!sent) return;
        const timer = setTimeout(onClose, 1200);
        return () => clearTimeout(timer);
    }, [sent]);
    const spec = specOf(curse.card);
    const handed = handedOver(curse);
    // Several asked for: a tap by mistake is likely
    const wanted = shotsWanted(curse);
    const missing =
        wanted > 1 || spec.answer ? wanted - shotsOf(curse).length : 0;
    const stops =
        curseCard(curse.card)?.stops ??
        (spec.noTransit ? "No new transit" : undefined);
    const chosen = useStore(secrets);
    // A Soothsayer guesses anew for each question
    const secretKey =
        curse.card === "soothsayer" ? nextForeseen(curse) : curse.id;
    const [mine, setMine] = useState<Record<string, string>>(
        curse.answers ?? {},
    );
    const theirs = answered(curse);
    const size = useStore(sizeNow);
    const open = done && !curse.doneAt;
    const problem = open ? answerProblem(curse, mine) : null;
    const tooSoon = open
        ? tooEarly(curse, size, now, gameClock.get()?.pauses)
        : null;
    const finish = () => {
        if (spec.answer) setAnswers(curse.id, mine);
        markDone(curse.id);
        setSent(true);
    };
    return (
        <Sheet label={`Curse: ${curse.name}`} onDismiss={onClose}>
            {fresh && <AnswerFirst curse={curse} />}
            <Head curse={curse} title={curse.name} onClose={onClose} />
            {curse.task && <p className="text-[17px]">{curse.task}</p>}
            {curse.despite && (
                <p className="flex items-start gap-1.5 text-[15px] font-semibold">
                    <TriangleAlert
                        aria-hidden
                        className="mt-0.5 size-4 shrink-0"
                    />
                    {hiding
                        ? "You sent this despite a warning. The seekers see that, but not why."
                        : "The hiders sent this despite a warning."}
                </p>
            )}
            {!hiding && <ZoneChange curse={curse} />}
            <PassengerStatus curse={curse} />
            {hiding && SECRET[curse.card ?? ""] && (
                <QuestionSelect
                    label={SECRET[curse.card!]}
                    value={chosen[secretKey] ?? ""}
                    onChange={(subject) => setSecret(secretKey, subject)}
                />
            )}
            {handed.length > 0 && <Values rows={handed} />}
            {(curse.photo || curse.subject) && (
                <div className="flex gap-2">
                    {curse.subject && (
                        <Captioned
                            photo={curse.subject}
                            label={spec.subject ?? "Photo"}
                        />
                    )}
                    {curse.photo && (
                        <Captioned photo={curse.photo} label="Card" />
                    )}
                </div>
            )}
            {hiding && spec.subject && !curse.subject && (
                <ProofPicker
                    label={spec.subject}
                    onPhoto={(photo) => photo && addSubject(curse.id, photo)}
                />
            )}
            {!hiding && spec.needsSubject && !curse.subject && (
                <p className="text-[15px] font-semibold">
                    The {spec.subject!.toLowerCase()} is still missing. Ask the
                    hiders.
                </p>
            )}
            {hiding && !curse.photo && curse.id !== "hold" && (
                <ProofPicker
                    onPhoto={(photo) => photo && addProof(curse.id, photo)}
                />
            )}
            <div className="flex items-center justify-between gap-3">
                <p
                    className={cn(
                        "flex items-center gap-2 rounded-md border px-2 py-1 text-[15px] font-semibold",
                        curse.blocks
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border",
                    )}
                >
                    {curse.blocks || stops ? (
                        <Ban aria-hidden className="size-5 shrink-0" />
                    ) : (
                        <Check aria-hidden className="size-5 shrink-0" />
                    )}
                    {curse.blocks
                        ? spec.noTransit
                            ? "No questions or new transit"
                            : "No questions"
                        : (stops ?? "Questions allowed")}
                </p>
                <p className="text-2xl font-bold tabular-nums">
                    {timeText(curse, now)}
                </p>
            </div>
            {!hiding && done && curse.doneAt && (
                <p role="status" className="text-[15px] font-semibold">
                    {inRoom && offline
                        ? "Sends when you are online"
                        : sent
                          ? "Sent"
                          : "Waiting for the hiders to confirm"}
                </p>
            )}
            <OnMap curse={curse} hiding={hiding} />
            <VacationStatus curse={curse} hiding={hiding} />
            {curse.shot && <LongShotStatus curse={curse} hiding={hiding} />}
            <CurseTools curse={curse} hiding={hiding} />
            {(hiding || done || !!spec.shots) &&
                !curse.shot &&
                !provesItself(curse) && (
                <Shots curse={curse} hiding={hiding} />
            )}
            {(hiding || !!curse.doneAt) && theirs.length > 0 && (
                <Values
                    rows={theirs.map((row) => ({
                        ...row,
                        label: hiding
                            ? row.label.replace("your", "their")
                            : row.label,
                    }))}
                />
            )}
            {!hiding && spec.answer && !curse.doneAt && (
                <>
                    <HandOverFields
                        fields={spec.answer}
                        values={mine}
                        onChange={setMine}
                    />
                    {problem && (
                        <p role="status" className="text-[15px] font-semibold">
                            {problem}
                        </p>
                    )}
                </>
            )}
            {!hiding && tooSoon && !tooSoon.soft && <Note>{tooSoon.text}</Note>}
            {!hiding && <PlaceStatus curse={curse} />}
            <FinePrint card={curse.card} />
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
                <SeekerButtons
                    ask={
                        asking === "fail"
                            ? `Failed? The hiders get ${curse.failMinutes} min.`
                            : asking === "early"
                              ? `${problem ?? tooSoon?.text ?? `${missing} ${missing === 1 ? "photo is" : "photos are"} missing.`} Done anyway?`
                              : null
                    }
                    yes={asking === "fail" ? "Yes, we failed" : "Yes, done"}
                    onBack={() => setAsking(null)}
                    onYes={() => {
                        setAsking(null);
                        if (asking === "early") return finish();
                        fail(curse.id, "seekers");
                        noticeToast(Skull, `Failed: ${curse.name}`, {
                            detail: `The hiders get ${curse.failMinutes} min. Everybody is told.`,
                        });
                    }}
                >
                    {done && !curse.doneAt && (
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={() =>
                                missing > 0 || tooSoon || problem
                                    ? setAsking("early")
                                    : finish()
                            }
                        >
                            We are done
                        </button>
                    )}
                    {!!curse.failMinutes && (
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => setAsking("fail")}
                        >
                            We failed
                        </button>
                    )}
                </SeekerButtons>
            )}
        </Sheet>
    );
};

const Popup = () => {
    const { list, now } = useActive();
    const hiding = useStore(hider).enabled;
    const arrived = useStore(popups);
    const opened = useStore(openedCurse);

    // On the passenger's phone only what they open to help with
    const locked = !!useStore(blockedBy);
    const fresh =
        hiding || locked ? undefined : list.find((c) => arrived.includes(c.id));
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
                fresh={!!fresh}
                onClose={close}
            />
        );
    }
    if (locked || opened !== CURSE_LIST || list.length === 0) return null;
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
                            <Skull aria-hidden className="size-5 shrink-0" />
                            <span className="min-w-0 flex-1 truncate font-semibold">
                                <Numbered curse={curse} />
                                {curse.name}
                            </span>
                            {curse.blocks && (
                                <Ban
                                    role="img"
                                    aria-label="No questions"
                                    className="size-4 shrink-0"
                                />
                            )}
                            <span className="shrink-0 text-[15px] tabular-nums">
                                {!curse.doneAt
                                    ? timeText(curse, now)
                                    : hiding
                                      ? "Done?"
                                      : "Waiting"}
                            </span>
                            <ChevronRight aria-hidden className="size-4" />
                        </button>
                    </li>
                ))}
            </ul>
        </Sheet>
    );
};

export const CursePopup = () => {
    const { list } = useActive();
    return (
        <>
            <TrapWatch />
            <CurseWatch />
            <PlaceWatch curses={list} />
            <Popup />
        </>
    );
};
