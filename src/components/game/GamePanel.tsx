import { useStore } from "@nanostores/react";
import {
    CirclePause,
    ClipboardCheck,
    Coffee,
    Flag,
    Play,
    Trash2,
    Trophy,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { EndGameOrShow } from "@/components/flow/FinalScreen";
import { RulesIcon } from "@/components/flow/RulesIcon";
import {
    actionClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { Disclosure } from "@/components/share/Disclosure";
import { type Fold, Folds } from "@/components/share/Folds";
import { Note, Rows, Sheet } from "@/components/share/parts";
import {
    addHidingTime,
    agreedBy,
    defaultTeam,
    deleteResult,
    found,
    hidersNow,
    hidersText,
    hidesText,
    isAgreed,
    joinNames,
    mySide,
    pauseGame,
    removePenalty,
    restGame,
    resultTimes,
    resumeGame,
    savedResult,
    startHiding,
    startSeekingNow,
    undoFound,
} from "@/lib/game/clock";
import { raiseFlag } from "@/lib/game/flags";
import {
    agreementState,
    endScreen,
    hidingMinutesOf,
    nextRound,
    openSetup,
    setupNow,
    startRound,
} from "@/lib/game/flow";
import {
    agreements,
    asks,
    bonusEntry,
    gameClock,
    gameNow,
    houseRules,
    penalties,
    replies,
    results,
    roundPlan,
    sizeNow,
    writeRecords,
} from "@/lib/game/ledger";
import {
    bestResults,
    formatClock,
    gainMs,
    type GameClock,
    hidingTime,
    type Penalty,
    type Result,
} from "@/lib/game/model";
import { standstill } from "@/lib/game/resting";
import { hider } from "@/lib/hider";
import { players } from "@/lib/share/gameRoom";
import { roomName } from "@/lib/share/incoming";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

import { BonusFix } from "./BonusFix";
import { useFlagged } from "./Flagged";
import { useClockText } from "./GameStrip";
import { Minutes, PenaltyAnswer } from "./ProposePenalty";

/** In a room the round starts from the set-up screen. */
const SetUp = ({ results: best }: { results: Fold | null }) => {
    const list = useStore(players);
    const plan = useStore(roundPlan);
    const what = useStore(setupNow);
    const { ready } = agreementState(
        list,
        plan?.hiders ?? [],
        useStore(agreements),
        what,
    );
    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 [&>button:not([aria-label])]:min-w-0 [&>button:not([aria-label])]:flex-1">
                <button
                    type="button"
                    className={ready ? actionClass : primaryClass}
                    onClick={openSetup}
                >
                    <ClipboardCheck aria-hidden className="size-4" />
                    {ready ? "Set-up" : "Set up the round"}
                </button>
                {ready && (
                    <button
                        type="button"
                        className={primaryClass}
                        onClick={startRound}
                    >
                        <Play aria-hidden className="size-4" />
                        Start
                    </button>
                )}
            </div>
            <Folds items={[best]} />
        </div>
    );
};

const StartClock = ({ results: best }: { results: Fold | null }) => {
    useStore(roomName);
    const $results = useStore(results);
    const size = useStore(sizeNow);
    const plan = useStore(roundPlan);
    const [team, setTeam] = useState<string | null>(null);
    const [chosen, setMinutes] = useState<number | null>(null);
    const minutes = chosen ?? hidingMinutesOf(plan, size);
    const hiders = hidersNow();
    const name = team ?? defaultTeam(hiders, $results);
    const before = [...new Set($results.map((r) => r.team))];
    const change = (
        <div className="flex flex-col gap-2">
            <label className="flex flex-col gap-1 text-[13px]">
                Team name
                <input
                    maxLength={60}
                    className={inputClass}
                    value={name}
                    onChange={(e) => setTeam(e.target.value)}
                />
            </label>
            {before.length > 0 && (
                <div className="flex flex-wrap gap-2">
                    {before.map((t) => (
                        <button
                            key={t}
                            type="button"
                            aria-pressed={t === name}
                            className={cn(
                                actionClass,
                                "aria-pressed:border-2 aria-pressed:border-primary",
                            )}
                            onClick={() => setTeam(t)}
                        >
                            {t}
                        </button>
                    ))}
                </div>
            )}
            <Minutes
                label="Hiding time in minutes"
                value={minutes}
                onChange={setMinutes}
            />
        </div>
    );
    return (
        <div className="flex flex-col gap-2">
            <button
                type="button"
                className={primaryClass}
                disabled={minutes === 0}
                onClick={() => startHiding({ minutes, team: name })}
            >
                <Play aria-hidden className="size-4" />
                Start hiding time
            </button>
            <Folds
                items={[
                    {
                        id: "change",
                        label: `${name.trim() || "Hiders"}, ${minutes} min`,
                        content: change,
                    },
                    best,
                ]}
            />
        </div>
    );
};

const PenaltyRow = ({ penalty }: { penalty: Penalty }) => {
    const side = mySide(useStore(hider).enabled);
    const alone = !useStore(room);
    const label = useStore(asks).find((a) => a.key === penalty.askKey)?.label;
    const agreed = isAgreed(penalty);
    const gain = penalty.minutes < 0;
    // Only the side that loses time by it may let an agreed one go
    const removable = agreed
        ? alone || side === (gain ? "hiders" : "seekers")
        : agreedBy(penalty, side);
    return (
        <li className="flex flex-col gap-1 py-1">
            <span className="flex justify-between gap-3 text-[15px]">
                <span className="min-w-0 break-words">
                    {gain && `+${-penalty.minutes} min, `}
                    {penalty.reason}
                    {label && `, ${label}`}
                </span>
                {!gain && (
                    <span className="shrink-0 tabular-nums">
                        {penalty.minutes} min
                    </span>
                )}
            </span>
            {!agreed && !agreedBy(penalty, side) ? (
                <PenaltyAnswer penalty={penalty} />
            ) : (
                <span className="flex items-center justify-between gap-2">
                    <Note>
                        {agreed ? "Agreed" : "Waiting for the other side"}
                    </Note>
                    {removable && (
                        <button
                            type="button"
                            className={cn(actionClass, "text-[13px]")}
                            onClick={() => removePenalty(penalty.id)}
                        >
                            {agreed ? "Remove" : "Withdraw"}
                        </button>
                    )}
                </span>
            )}
        </li>
    );
};

/** What was added to or came off the clock in this round, and what may still. */
const useDeductions = (
    clock: GameClock,
): { waiting: ReactNode; fold: Fold | null } => {
    const $asks = useStore(asks);
    const $replies = useStore(replies);
    const $penalties = useStore(penalties);
    const rules = useStore(houseRules);
    const side = mySide(useStore(hider).enabled);
    const now = gameNow();
    const late = $asks
        .map((ask) => ({
            ask,
            ms: hidingTime(clock, [ask], $replies, [], now, rules).late,
        }))
        .filter((x) => x.ms > 0);
    const count = late.length + $penalties.length;
    if (count === 0) return { waiting: null, fold: null };
    const list = (
        <Rows>
            {late.map(({ ask, ms }) => (
                <li
                    key={ask.key}
                    className="flex justify-between gap-3 py-1 text-[15px]"
                >
                    <span className="min-w-0 break-words">
                        Late answer, {ask.label}
                    </span>
                    <span className="shrink-0 tabular-nums">
                        {formatClock(ms)}
                    </span>
                </li>
            ))}
            {$penalties.map((p) => (
                <PenaltyRow key={p.id} penalty={p} />
            ))}
        </Rows>
    );
    // One which waits for an answer is not folded away
    return $penalties.some((p) => !agreedBy(p, side))
        ? { waiting: list, fold: null }
        : {
              waiting: null,
              fold: {
                  id: "deductions",
                  label: `Time changes (${count})`,
                  content: list,
              },
          };
};

const FoundButton = () => {
    const hiding = useStore(hider).enabled;
    /** When it was tapped; the time stops there, not at the confirmation. */
    const [at, setAt] = useState<number | null>(null);
    return (
        <>
            <button
                type="button"
                className={cn(
                    primaryClass,
                    "shrink-0 px-6 max-[359px]:px-2 max-[359px]:text-[13px]",
                )}
                onClick={() => setAt(Math.round(gameNow()))}
            >
                <Flag aria-hidden className="size-4" />
                {hiding ? "They found me" : "Found"}
            </button>
            {at !== null && (
                <Sheet label="Found" onDismiss={() => setAt(null)}>
                    <div className="flex items-center justify-between gap-2">
                        <h2 className="text-[17px] font-semibold">
                            {hiding
                                ? "Have they found you?"
                                : "Have the hiders been found?"}
                        </h2>
                        <RulesIcon section="endgame" />
                    </div>
                    <p className="text-[15px]">
                        Seen, and within 1.5 m. The clock stops for everybody.
                    </p>
                    <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => setAt(null)}
                        >
                            Not yet
                        </button>
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={() => {
                                found(at);
                                setAt(null);
                            }}
                        >
                            Stop the clock
                        </button>
                    </div>
                </Sheet>
            )}
        </>
    );
};

const Running = ({
    clock,
    results: best,
}: {
    clock: GameClock;
    results: Fold | null;
}) => {
    // The strip above the map has the time already
    const { phase, paused, late, Icon } = useClockText(clock);
    const { waiting, fold } = useDeductions(clock);
    const flagged = useFlagged();
    const pause = useStore(standstill);
    const state = paused
        ? pause?.kind === "rest"
            ? "Rest: nobody asks, answers or plans"
            : "Paused: nobody asks or answers"
        : late
          ? "Clock stopped until the late answer"
          : phase === "hiding"
            ? "Questions start after the hiding time"
            : null;
    const options = (phase === "hiding" || !paused) && {
        id: "clock",
        label: "Clock",
        content: (
            <div className="grid grid-cols-2 gap-2 [&>button]:min-w-0">
                {phase === "hiding" && (
                    <>
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => {
                                if (startSeekingNow()) {
                                    raiseFlag("seek", {
                                        title: "Hiding time ended early",
                                    });
                                }
                            }}
                        >
                            Seek now
                        </button>
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => {
                                if (addHidingTime(10)) {
                                    raiseFlag("later", {
                                        title: "Hiding time made longer",
                                        detail: `Now ${clock.hidingMinutes + 10} min`,
                                    });
                                }
                            }}
                        >
                            +10 min
                        </button>
                    </>
                )}
                {!paused && (
                    <>
                        <button
                            type="button"
                            className={actionClass}
                            onClick={pauseGame}
                        >
                            <CirclePause aria-hidden className="size-4" />
                            Pause all
                        </button>
                        <button
                            type="button"
                            className={actionClass}
                            onClick={restGame}
                        >
                            <Coffee aria-hidden className="size-4" />
                            Rest
                        </button>
                        <p className="col-span-2 text-[13px] text-muted-foreground">
                            Time stands still for everybody. In a rest nobody
                            may plan or look things up either.
                        </p>
                    </>
                )}
            </div>
        ),
    };
    return (
        <div className="flex flex-col gap-2">
            <div className="flex min-h-11 items-center gap-2">
                <Icon aria-hidden className="size-5 shrink-0" />
                <p className="min-w-0 flex-1 break-words">
                    <span className="block text-[15px] font-semibold max-[359px]:text-[13px]">
                        {hidesText(hidersText(clock), clock.hiders)}
                    </span>
                    {state && (
                        <span className="block text-[13px] text-muted-foreground">
                            {state}
                        </span>
                    )}
                </p>
                {paused ? (
                    <button
                        type="button"
                        className={cn(primaryClass, "shrink-0")}
                        onClick={resumeGame}
                    >
                        <Play aria-hidden className="size-4" />
                        Resume
                    </button>
                ) : (
                    phase === "seeking" && <FoundButton />
                )}
            </div>
            {waiting}
            <Folds items={[flagged, fold, options, best]} />
        </div>
    );
};

const times = (
    r: Pick<Result, "hidden" | "bonus" | "gains" | "penalty" | "percent">,
) =>
    [
        `Hidden ${formatClock(r.hidden)}`,
        r.bonus > gainMs(r.gains) &&
            `bonus ${formatClock(r.bonus - gainMs(r.gains))}${r.percent ? ` (with ${r.percent}%)` : ""}`,
        ...(r.gains ?? []).map((g) => `+${g.minutes} min, ${g.reason}`),
        r.penalty > 0 && `deducted ${formatClock(r.penalty)}`,
    ]
        .filter(Boolean)
        .join(", ");

const Finish = ({
    clock,
    results: best,
}: {
    clock: GameClock;
    results: Fold | null;
}) => {
    useStore(asks);
    useStore(replies);
    useStore(penalties);
    const typed = useStore(bonusEntry);
    const flagged = useFlagged();
    const bonus = typed?.round === clock.hidingFrom ? typed.minutes : 0;
    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 text-[15px] font-semibold tabular-nums">
                    {hidersText(clock)}{" "}
                    {clock.stoppedBy === undefined ? "found" : "stopped"} after{" "}
                    {formatClock(resultTimes(clock, bonus).hidden)}
                </p>
            </div>
            <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                <button
                    type="button"
                    className={primaryClass}
                    onClick={() => endScreen.set("open")}
                >
                    <Flag aria-hidden className="size-4" />
                    End screen
                </button>
                <button
                    type="button"
                    className={cn(actionClass, "text-[13px]")}
                    onClick={() => {
                        if (!undoFound()) return;
                        writeRecords({ "q:bonus": null });
                        raiseFlag("unfound", {
                            title:
                                clock.stoppedBy === undefined
                                    ? "Not found after all"
                                    : "The round goes on",
                            detail: "The clock runs again",
                        });
                    }}
                >
                    {clock.stoppedBy === undefined
                        ? "Not found after all"
                        : "Go on playing"}
                </button>
            </div>
            <Folds items={[flagged, best]} />
        </div>
    );
};

const Saved = ({
    result,
    results: best,
}: {
    result: Result;
    results: Fold | null;
}) => (
    <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 break-words text-[15px] font-semibold tabular-nums">
                Saved: {result.team}, {formatClock(result.total)}
            </p>
        </div>
        <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
            <button
                type="button"
                className={actionClass}
                onClick={() => endScreen.set("open")}
            >
                <Trophy aria-hidden className="size-4" />
                Leaderboard
            </button>
            <button
                type="button"
                className={primaryClass}
                onClick={() =>
                    room.get() ? endScreen.set("next") : nextRound(null)
                }
            >
                Next round
            </button>
        </div>
        <Note>Plan the next hiding place for up to 10 minutes.</Note>
        <BonusFix result={result}>
            <EndGameOrShow />
        </BonusFix>
        <Folds items={[best]} />
    </div>
);

const DeleteButton = ({ id, team }: { id: string; team: string }) => {
    const [sure, setSure] = useState(false);
    return (
        <button
            type="button"
            className={cn(actionClass, "self-start text-[13px]")}
            onClick={() => {
                if (!sure) return setSure(true);
                deleteResult(id);
                raiseFlag(
                    `result-${id}`,
                    { title: "Result deleted", detail: team },
                    { always: true },
                );
            }}
        >
            <Trash2 aria-hidden className="size-4" />
            {sure ? "Yes, delete" : "Delete"}
        </button>
    );
};

const useResults = (): Fold | null => {
    const $results = useStore(results);
    const running = !!useStore(gameClock);
    if ($results.length === 0) return null;
    const list = (
        <div className="flex flex-col items-start gap-2 [&>ul]:self-stretch">
            <Rows>
                {bestResults($results).map((best) => (
                    <li key={best.team}>
                        <Disclosure
                            label={
                                <span className="flex justify-between gap-3">
                                    <span className="min-w-0 break-words">
                                        {best.team}
                                    </span>
                                    <span className="shrink-0 font-semibold tabular-nums">
                                        {formatClock(best.total)}
                                    </span>
                                </span>
                            }
                        >
                            {$results
                                .filter((r) => r.team === best.team)
                                .map((r) => (
                                    <div
                                        key={r.id}
                                        className="flex flex-col gap-1 pb-2"
                                    >
                                        <p className="text-[15px] tabular-nums">
                                            {formatClock(r.total)}
                                            {r.names.length > 0 &&
                                                `, ${joinNames(r.names)}`}
                                        </p>
                                        <Note>{times(r)}</Note>
                                        <BonusFix result={r}>
                                            <DeleteButton
                                                id={r.id}
                                                team={r.team}
                                            />
                                        </BonusFix>
                                    </div>
                                ))}
                        </Disclosure>
                    </li>
                ))}
            </Rows>
            {!running && <EndGameOrShow />}
        </div>
    );
    return { id: "results", label: "Results", content: list };
};

const Round = () => {
    const clock = useStore(gameClock);
    const saved = savedResult(clock, useStore(results));
    const best = useResults();
    const inRoom = !!useStore(room);
    if (!clock) {
        return inRoom ? (
            <SetUp results={best} />
        ) : (
            <StartClock results={best} />
        );
    }
    if (saved) return <Saved result={saved} results={best} />;
    return clock.foundAt === null ? (
        <Running clock={clock} results={best} />
    ) : (
        // A new clock starts with an empty bonus
        <Finish key={clock.hidingFrom} clock={clock} results={best} />
    );
};

/** Clock controls, teams, penalties and results, for the Game panel. */
export const GamePanel = () => <Round />;
