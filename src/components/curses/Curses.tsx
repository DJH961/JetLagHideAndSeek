/** What a curse shows on every phone: its arrival, then a line on top. */
import { useStore } from "@nanostores/react";
import { type ReactNode, useEffect, useState } from "react";

import { IconTile, Line } from "@/components/game/Line";
import { noticeToast } from "@/components/game/NoticeToast";
import { Top } from "@/components/game/Top";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { Ban, ChevronRight, Skull, TriangleAlert, X } from "@/components/icons";
import { Note, Sheet } from "@/components/share/parts";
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
    isLasting,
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
import { raiseFlag } from "@/lib/game/flags";
import {
    asks,
    gameClock,
    gameNow,
    hidesAlone,
    replies,
    second,
    sizeNow,
} from "@/lib/game/ledger";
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
import { markSeen, RANK, topFresh } from "@/lib/topItems";
import { zoneRadius } from "@/lib/zoneRadius";

import { CurseArrival } from "./CurseArrival";
import { CurseFacts } from "./CurseFacts";
import { CurseHead } from "./CurseHead";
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

const Answer = ({ curse }: { curse: Curse }) => (
    <>
        <button
            type="button"
            className={actionClass}
            onClick={() => notYet(curse.id)}
        >
            Not yet
        </button>
        <button
            type="button"
            className={primaryClass}
            onClick={() => lift(curse.id)}
        >
            {onlyUnblocks(curse) ? "Unblock" : "Lift"}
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

const restText = (curse: Curse, now: number) => {
    if (isLasting(curse)) return "For the whole round";
    const time = timeText(curse, now);
    return /^[\d:]+$/.test(time) ? `${time} left` : time;
};

/** A running curse in the list on top: a torn label, which opens it. */
const TornCurse = ({
    curse,
    now,
    fresh,
}: {
    curse: Curse;
    now: number;
    fresh: boolean;
}) => (
    <button
        type="button"
        className="jl-torn flex min-h-14 w-full items-center gap-3 bg-curse px-4 py-3 text-left text-curse-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-ring"
        onClick={() => {
            markSeen("curse");
            openedCurse.set(curse.id);
        }}
    >
        <span className="min-w-0 flex-1 break-words">
            <span className="block font-show text-[15px] leading-tight">
                {curse.name}
                {fresh && (
                    <span className="ml-1.5 inline-block rounded bg-white px-1 text-[11px] leading-4 text-curse">
                        New
                    </span>
                )}
            </span>
            {curse.task && (
                <span className="mt-0.5 line-clamp-4 text-[14px] leading-snug">
                    {curse.task}
                </span>
            )}
            <span className="mt-1 flex flex-wrap items-center gap-x-3 text-[13px] font-semibold tabular-nums">
                {restText(curse, now)}
                {curse.blocks && (
                    <span className="inline-flex items-center gap-1">
                        <Ban aria-hidden className="size-3.5 shrink-0" />
                        No questions
                    </span>
                )}
            </span>
        </span>
        <Skull aria-hidden className="size-9 shrink-0" />
    </button>
);

/** The running curses: torn labels in the list on top, one in its row. */
const CurseLine = () => {
    const line = useLine();
    const { list, now } = useActive();
    const done = useDone(list);
    const fresh = useStore(topFresh).includes("curse");
    const shown = list.filter((c) => c !== done);
    const newest = Math.max(...shown.map((c) => c.at));
    return (
        <>
            {line && <CurseTop line={line} />}
            {shown.length > 0 && (
                <div className="flex flex-col gap-2 px-3 py-2">
                    {shown.map((curse) => (
                        <TornCurse
                            key={curse.id}
                            curse={curse}
                            now={now}
                            fresh={fresh && curse.at === newest}
                        />
                    ))}
                </div>
            )}
        </>
    );
};

const CurseTop = ({
    line: { urgent, lead, list, now },
}: {
    line: NonNullable<ReturnType<typeof useLine>>;
}) => {
    const first = lead ?? urgent[0] ?? list[0];
    const guess = list.find((c) => c.shot && shotState(c, now) === "guessing");
    const one = guess ?? (list.length === 1 ? first : undefined);
    const time = timeText(first, now);
    return (
        <Top
            id="curse"
            rank={RANK.curse}
            Icon={Skull}
            text={first.name}
            sub={restText(first, now)}
            end={first.until != null ? time : undefined}
            count={list.length}
            say={
                list.length > 1
                    ? `${first.name} and ${list.length - 1} more`
                    : undefined
            }
            blocks={urgent.some((c) => c.blocks)}
            tone="curse"
            // Those for the rest of the round only get an icon
            quiet={urgent.length === 0}
            about={list.map((c) => c.id)}
            // A guess runs out; the list has them all
            onTap={one && (() => openedCurse.set(one.id))}
        />
    );
};

/** The same for the Game tab, in its own frame. */
export const CurseRow = () => {
    const line = useLine();
    if (!line) return null;
    const { lead, list, now } = line;
    const first = lead ?? list[0];
    const more = list.length - 1;
    return (
        <button
            type="button"
            className="mx-2 flex min-h-11 shrink-0 items-center gap-2 rounded-md bg-curse px-3 py-1.5 text-left text-curse-foreground hover:bg-curse/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => {
                markSeen("curse");
                openedCurse.set(more ? CURSE_LIST : list[0].id);
            }}
        >
            <Skull aria-hidden className="size-5 shrink-0" />
            <span className="min-w-0 flex-1 break-words text-[15px] font-semibold leading-tight">
                {first.name}
                {more > 0 && ` +${more}`}
            </span>
            <span className="shrink-0 text-[13px] tabular-nums">
                {timeText(first, now)}
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0" />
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

/** For hiders: the seekers say they are done. */
const DoneBanner = () => {
    const { list } = useActive();
    const done = useDone(list);
    if (!done) return <CurseLine />;
    return (
        <>
            <CurseLine />
            <Top
                id="done"
                rank={RANK.done}
                Icon={Skull}
                text={`Done? ${done.name}`}
                tone="ask"
                about={[`${done.id}-${done.doneAt}`]}
            />
            <Line
                id="done"
                Icon={Skull}
                tone="curse"
                title={
                    <>
                        <Numbered curse={done} />
                        {done.name}
                    </>
                }
                detail={
                    list.length > 1
                        ? `The seekers say they are done. ${list.length - 1} more running`
                        : "The seekers say they are done"
                }
                onTap={() =>
                    openedCurse.set(list.length > 1 ? CURSE_LIST : done.id)
                }
            >
                <Answer curse={done} />
            </Line>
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
    <CurseHead title={title} number={curse?.number} large={!!curse}>
        <RulesIcon section="curses" />
        <button
            type="button"
            aria-label="Close"
            className="flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={onClose}
        >
            <X aria-hidden className="size-5" />
        </button>
    </CurseHead>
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

/** What a curse does to the game, as a few signs. */
const Facts = ({
    curse,
    now,
    hiding,
}: {
    curse: Curse;
    now: number;
    hiding: boolean;
}) => {
    const left = questionsLeft(curse);
    const time = timeText(curse, now);
    return (
        <CurseFacts
            blocks={curse.blocks}
            stops={
                curseCard(curse.card)?.stops ??
                (specOf(curse.card).noTransit ? "No new transit" : undefined)
            }
            time={
                curse.shot && shotState(curse, now) === "guessing"
                    ? `${time} to guess`
                    : left !== null
                      ? `${left} of ${curse.questions} questions left`
                      : /\d:\d/.test(time)
                        ? `${time} left`
                        : time
            }
            bonus={
                curse.failMinutes
                    ? hiding
                        ? `You get ${curse.failMinutes} min if they fail`
                        : `Hiders get ${curse.failMinutes} min if you fail`
                    : undefined
            }
        />
    );
};

/** What the hiders gave along with it: values and pictures. */
const Handed = ({ curse }: { curse: Curse }) => {
    const rows = handedOver(curse);
    const { photo, subject } = curse;
    return (
        <>
            {rows.length > 0 && <Values rows={rows} />}
            {(photo || subject) && (
                <div className="flex gap-2">
                    {subject && (
                        <Captioned
                            photo={subject}
                            label={specOf(curse.card).subject ?? "Photo"}
                        />
                    )}
                    {photo && <Captioned photo={photo} label="Card" />}
                </div>
            )}
        </>
    );
};

const SubjectMissing = ({ curse }: { curse: Curse }) => {
    const { needsSubject, subject } = specOf(curse.card);
    return needsSubject && !curse.subject ? (
        <p className="text-[15px] font-semibold">
            The {subject!.toLowerCase()} is still missing. Ask the hiders.
        </p>
    ) : null;
};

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
    onClose,
}: {
    curse: Curse;
    now: number;
    hiding: boolean;
    onClose: () => void;
}) => {
    const [asking, setAsking] = useState<"fail" | "early" | null>(null);
    const [sent, setSent] = useState(false);
    const offline = useStore(roomStatus).state === "offline";
    const inRoom = !!useStore(room);
    const alone = useStore(hidesAlone);
    const done = canBeDone(curse);
    // Long enough to read "Sent"
    useEffect(() => {
        if (!sent) return;
        const timer = setTimeout(onClose, 1200);
        return () => clearTimeout(timer);
    }, [sent]);
    const spec = specOf(curse.card);
    // Several asked for: a tap by mistake is likely
    const wanted = shotsWanted(curse);
    const missing =
        wanted > 1 || spec.answer ? wanted - shotsOf(curse).length : 0;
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
    const changeTime = (minutes: number) => {
        extend(curse.id, minutes);
        raiseFlag(`time-${curse.id}`, {
            title: `Curse made ${minutes > 0 ? "longer" : "shorter"}: ${curse.name}`,
        });
    };
    const finish = () => {
        if (spec.answer) setAnswers(curse.id, mine);
        markDone(curse.id);
        setSent(true);
    };
    return (
        <Sheet label={`Curse: ${curse.name}`} onDismiss={onClose}>
            <Head curse={curse} title={curse.name} onClose={onClose} />
            {curse.task && (
                <p className="break-words text-[17px] leading-snug">
                    {curse.task}
                </p>
            )}
            <Facts curse={curse} now={now} hiding={hiding} />
            {curse.despite && (
                <p className="flex items-start gap-1.5 text-[15px] font-semibold">
                    <TriangleAlert
                        aria-hidden
                        className="mt-0.5 size-4 shrink-0"
                    />
                    {alone
                        ? "You played this despite a warning."
                        : hiding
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
            <Handed curse={curse} />
            {hiding && spec.subject && !curse.subject && (
                <ProofPicker
                    label={spec.subject}
                    onPhoto={(photo) => photo && addSubject(curse.id, photo)}
                />
            )}
            {!hiding && <SubjectMissing curse={curse} />}
            {hiding && !curse.photo && curse.id !== "hold" && (
                <ProofPicker
                    onPhoto={(photo) => photo && addProof(curse.id, photo)}
                />
            )}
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
                !provesItself(curse) && <Shots curse={curse} hiding={hiding} />}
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
                                onClick={() => changeTime(-5)}
                            >
                                -5 min
                            </button>
                            <button
                                type="button"
                                className={actionClass}
                                aria-label="5 minutes longer"
                                onClick={() => changeTime(5)}
                            >
                                +5 min
                            </button>
                        </>
                    )}
                    {!inRoom && !!curse.failMinutes && (
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => {
                                if (asking !== "fail") return setAsking("fail");
                                setAsking(null);
                                // Nobody else can say so without a room
                                fail(curse.id, "seekers");
                            }}
                        >
                            {asking === "fail"
                                ? `Yes, +${curse.failMinutes} min`
                                : "They failed"}
                        </button>
                    )}
                    {curse.doneAt ? (
                        <Answer curse={curse} />
                    ) : (
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={() => lift(curse.id)}
                        >
                            {!inRoom && done
                                ? "They did it"
                                : onlyUnblocks(curse)
                                  ? "Unblock"
                                  : "Lift"}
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
                        if (asking === "early") {
                            raiseFlag(`early-${curse.id}`, {
                                title: `Said done early: ${curse.name}`,
                                detail: (
                                    problem ??
                                    tooSoon?.text ??
                                    "Photos are missing"
                                ).replace(/\.$/, ""),
                            });
                            return finish();
                        }
                        fail(curse.id, "seekers");
                        noticeToast(Skull, `Failed: ${curse.name}`, {
                            detail: `The hiders get ${curse.failMinutes} min. Everybody is told.`,
                        });
                    }}
                >
                    {!!curse.failMinutes && (
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => setAsking("fail")}
                        >
                            We failed
                        </button>
                    )}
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
    const shown = list.find((c) => c.id === opened);
    const close = () => openedCurse.set(null);
    if (fresh) {
        const away = () =>
            popups.set(popups.get().filter((id) => id !== fresh.id));
        const read = () => {
            away();
            markSeen("curse");
        };
        return (
            <CurseArrival
                key={fresh.id}
                curse={fresh}
                now={now}
                facts={
                    <>
                        <Facts curse={fresh} now={now} hiding={false} />
                        <ZoneChange curse={fresh} />
                    </>
                }
                handed={
                    <>
                        <Handed curse={fresh} />
                        <SubjectMissing curse={fresh} />
                    </>
                }
                onOkay={read}
                onLater={away}
                onOpen={() => {
                    read();
                    openedCurse.set(fresh.id);
                }}
            />
        );
    }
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
    if (locked || opened !== CURSE_LIST || list.length === 0) return null;
    return (
        <Sheet label="Curses" onDismiss={close}>
            <Head title="Curses" onClose={close} />
            <ul className="flex flex-col divide-y divide-border">
                {list.map((curse) => (
                    <li key={curse.id}>
                        <button
                            type="button"
                            className="flex min-h-14 w-full items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                            onClick={() => openedCurse.set(curse.id)}
                        >
                            <IconTile Icon={Skull} tone="curse" />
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
