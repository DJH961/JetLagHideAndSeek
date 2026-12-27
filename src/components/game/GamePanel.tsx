import { useStore } from "@nanostores/react";
import { Flag, Play, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";

import {
    actionClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { NewRoundButton } from "@/components/NewRound";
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
    isAgreed,
    joinNames,
    mySide,
    pauseGame,
    removePenalty,
    resultTimes,
    resumeGame,
    savedResult,
    saveResult,
    startHiding,
    startSeekingNow,
    undoFound,
} from "@/lib/game/clock";
import {
    asks,
    bonusEntry,
    gameClock,
    gameNow,
    houseRules,
    penalties,
    replies,
    results,
    sizeNow,
    writeRecords,
} from "@/lib/game/ledger";
import {
    bestResults,
    formatClock,
    type GameClock,
    hidingTime,
    type Penalty,
    type Result,
} from "@/lib/game/model";
import { HIDING_MINUTES } from "@/lib/game/rules";
import { hider } from "@/lib/hider";
import { players } from "@/lib/share/gameRoom";
import { roomName } from "@/lib/share/incoming";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

import { BonusFix } from "./BonusFix";
import { useClockText } from "./GameStrip";
import { Minutes, PenaltyAnswer } from "./ProposePenalty";

const StartClock = ({ results: best }: { results: Fold | null }) => {
    useStore(players);
    useStore(roomName);
    const inRoom = !!useStore(room);
    const $results = useStore(results);
    const size = useStore(sizeNow);
    const [team, setTeam] = useState<string | null>(null);
    const [chosen, setMinutes] = useState<number | null>(null);
    const minutes = chosen ?? HIDING_MINUTES[size];
    const hiders = hidersNow();
    const name = team ?? defaultTeam(hiders, $results);
    const before = [...new Set($results.map((r) => r.team))];
    const change = (
        <div className="flex flex-col gap-2">
            {inRoom && (
                <Note>
                    {hiders.length > 0
                        ? `Hiding now: ${joinNames(hiders.map((h) => h.name)) || "unnamed"}`
                        : "Nobody has chosen Hider yet."}
                </Note>
            )}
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
    // Only the side that gains from it may let an agreed one go
    const removable = agreed
        ? alone || side === "seekers"
        : agreedBy(penalty, side);
    return (
        <li className="flex flex-col gap-1 py-1">
            <span className="flex justify-between gap-3 text-[15px]">
                <span className="min-w-0 break-words">
                    {penalty.reason}
                    {label && `, ${label}`}
                </span>
                <span className="shrink-0 tabular-nums">
                    {penalty.minutes} min
                </span>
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

/** What came off the clock in this round, and what may still. */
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
                  label: `Deductions (${count})`,
                  content: list,
              },
          };
};

const FoundButton = () => {
    /** When it was tapped; the time stops there, not at the confirmation. */
    const [at, setAt] = useState<number | null>(null);
    return (
        <>
            <button
                type="button"
                className={cn(primaryClass, "shrink-0 px-6")}
                onClick={() => setAt(Math.round(gameNow()))}
            >
                <Flag aria-hidden className="size-4" />
                Found
            </button>
            {at !== null && (
                <Sheet label="Found" onDismiss={() => setAt(null)}>
                    <h2 className="text-[17px] font-semibold">
                        Have the hiders been found?
                    </h2>
                    <p className="text-[15px]">
                        Seen, and within 1.5 m. The clock stops for everybody.
                    </p>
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
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => setAt(null)}
                    >
                        Not yet
                    </button>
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
    const state = paused
        ? "Paused"
        : late
          ? "Clock stopped until the late answer"
          : phase === "hiding"
            ? "Questions start after the hiding time"
            : null;
    const options = (phase === "hiding" || !paused) && {
        id: "clock",
        label: "Clock",
        content: (
            <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                {phase === "hiding" && (
                    <>
                        <button
                            type="button"
                            className={actionClass}
                            onClick={startSeekingNow}
                        >
                            Seek now
                        </button>
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => addHidingTime(10)}
                        >
                            +10 min
                        </button>
                    </>
                )}
                {!paused && (
                    <button
                        type="button"
                        className={actionClass}
                        onClick={pauseGame}
                    >
                        Pause all
                    </button>
                )}
            </div>
        ),
    };
    return (
        <div className="flex flex-col gap-2">
            <div className="flex min-h-11 items-center gap-2">
                <Icon aria-hidden className="size-5 shrink-0" />
                <p className="min-w-0 flex-1 break-words">
                    <span className="block text-[15px] font-semibold">
                        {clock.team} hides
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
            <Folds items={[fold, options, best]} />
        </div>
    );
};

const times = (r: Pick<Result, "hidden" | "bonus" | "penalty">) =>
    [
        `Hidden ${formatClock(r.hidden)}`,
        r.bonus > 0 && `bonus ${formatClock(r.bonus)}`,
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
    const $penalties = useStore(penalties);
    // Shared, so that every phone shows and saves the same total
    const typed = useStore(bonusEntry);
    const bonus = typed?.round === clock.hidingFrom ? typed.minutes : 0;
    const setBonus = (minutes: number) =>
        writeRecords({ "q:bonus": { round: clock.hidingFrom, minutes } });
    const result = resultTimes(clock, bonus);
    const open = $penalties.filter((p) => !isAgreed(p)).length;
    const { waiting, fold } = useDeductions(clock);
    return (
        <div className="flex flex-col gap-2">
            <p className="text-[15px] font-semibold">
                {clock.team} found after {formatClock(result.hidden)}
            </p>
            {waiting}
            <Minutes
                label="Time bonus cards in hand, in minutes"
                value={bonus}
                onChange={setBonus}
            />
            <p className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
                <span className="text-[17px] font-bold">
                    Total {formatClock(result.total)}
                </span>
                {(result.bonus > 0 || result.penalty > 0) && (
                    <span className="text-[13px]">{times(result)}</span>
                )}
            </p>
            {result.late > 0 && (
                <Note>
                    Late answers already took off {formatClock(result.late)}.
                </Note>
            )}
            {open > 0 && (
                <Note>
                    {open === 1 ? "1 deduction is" : `${open} deductions are`}{" "}
                    not agreed yet and will not count.
                </Note>
            )}
            <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                <button
                    type="button"
                    className={primaryClass}
                    onClick={() => saveResult({ bonusMinutes: bonus })}
                >
                    Save result
                </button>
                <button
                    type="button"
                    className={cn(actionClass, "text-[13px]")}
                    onClick={() => {
                        if (undoFound()) writeRecords({ "q:bonus": null });
                    }}
                >
                    Not found, keep counting
                </button>
            </div>
            <Folds items={[fold, best]} />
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
        <div className="flex items-center justify-between gap-2">
            <p className="min-w-0 break-words text-[15px] font-semibold tabular-nums">
                Saved: {result.team}, {formatClock(result.total)}
            </p>
            <NewRoundButton className="shrink-0" />
        </div>
        <Note>Plan the next hiding place for up to 10 minutes.</Note>
        <BonusFix result={result} />
        <Folds items={[best]} />
    </div>
);

const DeleteButton = ({ id }: { id: string }) => {
    const [sure, setSure] = useState(false);
    return (
        <button
            type="button"
            className={cn(actionClass, "self-start text-[13px]")}
            onClick={() => (sure ? deleteResult(id) : setSure(true))}
        >
            <Trash2 aria-hidden className="size-4" />
            {sure ? "Tap again to delete" : "Delete"}
        </button>
    );
};

const useResults = (): Fold | null => {
    const $results = useStore(results);
    if ($results.length === 0) return null;
    const list = (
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
                                        <DeleteButton id={r.id} />
                                    </BonusFix>
                                </div>
                            ))}
                    </Disclosure>
                </li>
            ))}
        </Rows>
    );
    return { id: "results", label: "Results", content: list };
};

const Round = () => {
    const clock = useStore(gameClock);
    const saved = savedResult(clock, useStore(results));
    const best = useResults();
    if (!clock) return <StartClock results={best} />;
    if (saved) return <Saved result={saved} results={best} />;
    return clock.foundAt === null ? (
        <Running clock={clock} results={best} />
    ) : (
        // A new clock starts with an empty bonus
        <Finish key={clock.hidingFrom} clock={clock} results={best} />
    );
};

/** Clock controls, teams, penalties and results, for the Room panel. */
export const GamePanel = () => <Round />;
