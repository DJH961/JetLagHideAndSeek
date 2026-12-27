import { useStore } from "@nanostores/react";
import { ChevronDown, Flag, Play, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";

import {
    actionClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { NewRoundButton } from "@/components/NewRound";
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
    gameClock,
    gameNow,
    penalties,
    replies,
    results,
    sizeNow,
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

import { useClockText } from "./GameStrip";
import { Minutes, PenaltyAnswer } from "./ProposePenalty";

const Disclosure = ({
    label,
    children,
}: {
    label: ReactNode;
    children: ReactNode;
}) => {
    const [open, setOpen] = useState(false);
    return (
        <div className="flex flex-col gap-2">
            <button
                type="button"
                aria-expanded={open}
                className="flex min-h-11 items-center justify-between gap-2 text-left text-[15px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setOpen(!open)}
            >
                <span className="min-w-0 flex-1 break-words">{label}</span>
                <ChevronDown
                    aria-hidden
                    className={cn("size-4 shrink-0", open && "rotate-180")}
                />
            </button>
            {open && children}
        </div>
    );
};

const StartClock = () => {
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
            <Disclosure
                label={`${name.trim() || "Hiders"}, ${minutes} min. Change`}
            >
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
            </Disclosure>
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
        <li className="flex flex-col gap-1 py-2">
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
const Deductions = ({ clock }: { clock: GameClock }) => {
    const $asks = useStore(asks);
    const $replies = useStore(replies);
    const $penalties = useStore(penalties);
    const now = gameNow();
    const late = $asks
        .map((ask) => ({
            ask,
            ms: hidingTime(clock, [ask], $replies, [], now).late,
        }))
        .filter((x) => x.ms > 0);
    if (late.length === 0 && $penalties.length === 0) return null;
    return (
        <div>
            <h4 className="text-[15px] font-semibold">Deductions</h4>
            <Rows>
                {late.map(({ ask, ms }) => (
                    <li
                        key={ask.key}
                        className="flex justify-between gap-3 py-2 text-[15px]"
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
        </div>
    );
};

const FoundButton = () => {
    /** When it was tapped; the time stops there, not at the confirmation. */
    const [at, setAt] = useState<number | null>(null);
    return (
        <>
            <button
                type="button"
                className={primaryClass}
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

const Running = ({ clock }: { clock: GameClock }) => {
    const { phase, paused, late, text, Icon } = useClockText(clock);
    return (
        <div className="flex flex-col gap-2">
            <p className="flex items-center gap-2 text-[22px] font-bold tabular-nums">
                <Icon aria-hidden className="size-5 shrink-0" />
                {text}
            </p>
            <Note>
                {clock.team} hides.
                {phase === "hiding" && " Questions start after the hiding time."}
                {late && " The clock stands still until the late answer."}
            </Note>
            {paused ? (
                <button
                    type="button"
                    className={primaryClass}
                    onClick={resumeGame}
                >
                    <Play aria-hidden className="size-4" />
                    Resume
                </button>
            ) : (
                phase === "seeking" && <FoundButton />
            )}
            <Deductions clock={clock} />
            {(phase === "hiding" || !paused) && (
                <Disclosure label="More">
                    {phase === "hiding" && (
                        <>
                            <button
                                type="button"
                                className={actionClass}
                                onClick={startSeekingNow}
                            >
                                Start seeking now
                            </button>
                            <button
                                type="button"
                                className={actionClass}
                                onClick={() => addHidingTime(10)}
                            >
                                Add 10 min of hiding time
                            </button>
                        </>
                    )}
                    {!paused && (
                        <button
                            type="button"
                            className={actionClass}
                            onClick={pauseGame}
                        >
                            Pause all timers
                        </button>
                    )}
                </Disclosure>
            )}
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

const Finish = ({ clock }: { clock: GameClock }) => {
    useStore(asks);
    useStore(replies);
    const $penalties = useStore(penalties);
    const [bonus, setBonus] = useState(0);
    const result = resultTimes(clock, bonus);
    const open = $penalties.filter((p) => !isAgreed(p)).length;
    return (
        <div className="flex flex-col gap-2">
            <p className="text-[17px] font-semibold">
                {clock.team} found after {formatClock(result.hidden)}
            </p>
            {result.late > 0 && (
                <Note>
                    Late answers already took off {formatClock(result.late)}.
                </Note>
            )}
            <Deductions clock={clock} />
            <Minutes
                label="Time bonus cards in hand, in minutes"
                value={bonus}
                onChange={setBonus}
            />
            <p className="text-[15px] tabular-nums">{times(result)}</p>
            <p className="text-[22px] font-bold tabular-nums">
                Total {formatClock(result.total)}
            </p>
            {open > 0 && (
                <Note>
                    {open === 1 ? "1 deduction is" : `${open} deductions are`}{" "}
                    not agreed yet and will not count.
                </Note>
            )}
            <button
                type="button"
                className={primaryClass}
                onClick={() => saveResult({ bonusMinutes: bonus })}
            >
                Save result
            </button>
            <button type="button" className={actionClass} onClick={undoFound}>
                Not found, keep counting
            </button>
        </div>
    );
};

const Saved = ({ result }: { result: Result }) => (
    <div className="flex flex-col gap-2">
        <p className="text-[17px] font-semibold tabular-nums">
            Saved: {result.team}, {formatClock(result.total)}
        </p>
        <Note>Plan the next hiding place for up to 10 minutes.</Note>
        <NewRoundButton />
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

const Results = () => {
    const $results = useStore(results);
    if ($results.length === 0) return null;
    return (
        <div>
            <h3 className="text-[15px] font-semibold">Best hiding times</h3>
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
                                        <DeleteButton id={r.id} />
                                    </div>
                                ))}
                        </Disclosure>
                    </li>
                ))}
            </Rows>
        </div>
    );
};

const Round = () => {
    const clock = useStore(gameClock);
    const saved = savedResult(clock, useStore(results));
    if (!clock) return <StartClock />;
    if (saved) return <Saved result={saved} />;
    return clock.foundAt === null ? (
        <Running clock={clock} />
    ) : (
        // A new clock starts with an empty bonus
        <Finish key={clock.hidingFrom} clock={clock} />
    );
};

/** Clock controls, teams, penalties and results, for the Room panel. */
export const GamePanel = () => (
    <div className="flex flex-col gap-3">
        <Round />
        <Results />
    </div>
);
