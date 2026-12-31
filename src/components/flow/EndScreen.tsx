import { useStore } from "@nanostores/react";
import {
    Crown,
    Flag,
    type LucideIcon,
    Map as MapIcon,
    Trophy,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { BonusCards } from "@/components/deck/BonusCards";
import { BonusFix, Percent } from "@/components/game/BonusFix";
import { Minutes, PenaltyAnswer } from "@/components/game/ProposePenalty";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { Note } from "@/components/share/parts";
import { panel } from "@/lib/appearance";
import {
    agreedBy,
    hidersText,
    isAgreed,
    joinNames,
    mySide,
    resultTimes,
    savedResult,
    saveResult,
    undoFound,
} from "@/lib/game/clock";
import {
    endKey,
    endScreen,
    isMyRound,
    leaderboard,
    nextRound,
    revealHiding,
    see,
    setupScreen,
    suggestNextHiders,
} from "@/lib/game/flow";
import { dealtBy, deckNow, handWorth, usesDeck } from "@/lib/game/hiderDeck";
import { isKeptOpen } from "@/lib/game/keepsakes";
import {
    asks,
    bonusEntry,
    curses,
    gameNow,
    houseRules,
    keeps,
    penalties,
    replies,
    results,
    reveals,
    sizeNow,
    writeRecords,
} from "@/lib/game/ledger";
import {
    askedInRound,
    formatClock,
    gainMs,
    type GameClock,
    hidingTime,
    type Result,
} from "@/lib/game/model";
import { hider } from "@/lib/hider";
import { openPage } from "@/lib/panelPages";
import { players } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

import { EndGameOrShow } from "./FinalScreen";
import { KeptCheck } from "./KeptCheck";
import { RulesIcon } from "./RulesIcon";
import { Screen, sideBySide, Sparks } from "./Screen";

const COUNT_MS = 1600;

/** Counts up to `target` once, unless skipped or motion is unwanted. */
const useCountUp = (target: number, skip: boolean) => {
    const [value, setValue] = useState(0);
    const [done, setDone] = useState(false);
    useEffect(() => {
        if (
            done ||
            skip ||
            window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ) {
            setDone(true);
            return;
        }
        let frame = 0;
        const from = performance.now();
        const step = (now: number) => {
            const part = Math.min(1, Math.max(0, now - from) / COUNT_MS);
            setValue(target * (1 - (1 - part) ** 3));
            if (part < 1) frame = requestAnimationFrame(step);
            else setDone(true);
        };
        frame = requestAnimationFrame(step);
        return () => cancelAnimationFrame(frame);
    }, [target, skip, done]);
    return done ? target : value;
};

/** One number of the sum below the total. */
const Part = ({
    label,
    ms,
    sign,
}: {
    label: string;
    ms: number;
    sign?: string;
}) => (
    <>
        {sign && (
            <span aria-hidden className="text-[19px] text-muted-foreground">
                {sign}
            </span>
        )}
        <div className="flex flex-col-reverse items-center">
            <dt className="text-[13px] text-muted-foreground">{label}</dt>
            <dd className="text-[19px] font-semibold leading-6 tabular-nums">
                {sign && <span className="sr-only">{sign}</span>}
                {formatClock(ms)}
            </dd>
        </div>
    </>
);

/** What this is all about: the total, how it came to be, and never a scroll away. */
const Total = ({
    icon: Icon,
    title,
    caption,
    shown,
    sum,
    after,
}: {
    icon: LucideIcon;
    title: string;
    caption: string;
    /** While it counts up; else the total. */
    shown?: number;
    sum: { hidden: number; bonus: number; total: number };
    after: string;
}) => {
    // Late answers and penalties; a total is never below zero
    const less = sum.hidden + sum.bonus - sum.total;
    return (
        <header className="border-b bg-card">
            <div className="flex min-h-11 items-center gap-2 pl-4 pr-1">
                <Icon aria-hidden className="size-5 shrink-0" />
                <h2 className="min-w-0 flex-1 text-[17px] font-semibold">
                    {title}
                </h2>
                <RulesIcon section="results" />
            </div>
            <div className="relative px-4 pb-4 pt-1 text-center">
                <Sparks />
                <p className="text-[15px]">{caption}</p>
                <p className="text-[56px] font-black leading-none tabular-nums">
                    {formatClock(shown ?? sum.total)}
                </p>
                {(sum.bonus > 0 || less > 0) && (
                    <dl className="flex items-start justify-center gap-3 pt-1">
                        <Part label="Hidden" ms={sum.hidden} />
                        {sum.bonus > 0 && (
                            <Part label="Bonus" ms={sum.bonus} sign="+" />
                        )}
                        {less > 0 && (
                            <Part label="Deducted" ms={less} sign="−" />
                        )}
                    </dl>
                )}
                <p className="pt-1 text-[13px] text-muted-foreground">
                    {after}
                </p>
            </div>
        </header>
    );
};

const useRound = (clock: GameClock) => {
    const inRoom = !!useStore(room);
    const enabled = useStore(hider).enabled;
    const count = askedInRound(useStore(asks), useStore(replies), clock);
    // Without a room only this phone plays, so the role tells
    const iHid = inRoom
        ? isMyRound(clock.hiders.map((h) => h.clientId))
        : enabled;
    return {
        inRoom,
        enabled,
        iHid,
        questions: `${count} ${count === 1 ? "question" : "questions"}`,
        headline:
            clock.stoppedBy !== undefined
                ? "Round ended"
                : iHid
                  ? "They found you"
                  : "Found",
        hid: iHid ? "You hid for" : `${hidersText(clock)} hid for`,
    };
};

const close = (clock: GameClock) => {
    see({
        end: endKey(clock.foundAt!, !!savedResult(clock, results.get())),
    });
    endScreen.set("off");
};

/** Before the result is saved: bonus cards, deductions, total. */
const Count = ({ clock }: { clock: GameClock }) => {
    const { iHid, inRoom, hid, headline, questions, enabled } = useRound(clock);
    const $asks = useStore(asks);
    const $replies = useStore(replies);
    const $penalties = useStore(penalties);
    const rules = useStore(houseRules);
    const typed = useStore(bonusEntry);
    const bonus = typed?.round === clock.hidingFrom ? typed.minutes : 0;
    const percent =
        (typed?.round === clock.hidingFrom ? typed.percent : 0) ?? 0;
    const write = (minutes: number, percent: number, hand = false) =>
        writeRecords({
            "q:bonus": {
                round: clock.hidingFrom,
                minutes,
                percent,
                ...(hand && { hand }),
            },
        });
    const [skip, setSkip] = useState(false);
    const [here, setHere] = useState(false);
    const [missed, setMissed] = useState(false);
    const checks = useRef<HTMLDivElement>(null);
    useStore(curses);
    useStore(keeps);
    const result = resultTimes(clock, bonus, percent);
    const shown = useCountUp(result.total, skip);
    const enters = !inRoom || iHid || here;

    // From the hand in the app, unless something was entered already
    const dealt = useStore(usesDeck);
    const other = useStore(dealtBy);
    const deck = useStore(deckNow);
    const size = useStore(sizeNow);
    const fromHand =
        dealt && iHid && deck?.round === clock.hidingFrom
            ? handWorth(deck.hand, size, result.hidden)
            : null;
    const entered = typed?.round === clock.hidingFrom;
    // Follows cards which are only drawn or discarded now, until typed over
    const follows = !entered || !!typed?.hand;
    useEffect(() => {
        if (!fromHand || !follows) return;
        const same = fromHand.minutes === bonus && fromHand.percent === percent;
        if (!entered || !same) {
            write(fromHand.minutes, fromHand.percent, true);
        }
    }, [fromHand?.minutes, fromHand?.percent, entered, follows]);

    /** What is more than minutes on cards, one by one. */
    const items = [
        result.factor !== 1 && {
            key: "factor",
            label: `Tiny Home: bonus x ${result.factor}`,
            ms: result.bonus - result.share - gainMs(result.gains),
        },
        percent > 0 && {
            key: "percent",
            label: `${percent}% of ${formatClock(result.hidden)}`,
            ms: result.share,
        },
        ...result.gains.map((gain, i) => ({
            key: `gain-${i}`,
            label: gain.reason,
            ms: gain.minutes * 60_000,
        })),
        ...$asks
            .map((ask) => ({
                key: `late-${ask.key}`,
                label: `Late answer, ${ask.label}`,
                ms: -hidingTime(clock, [ask], $replies, [], gameNow(), rules)
                    .late,
            }))
            .filter((l) => l.ms < 0),
        ...$penalties
            .filter((p) => isAgreed(p) && p.minutes > 0)
            .map((p) => ({
                key: p.id,
                label: p.reason,
                ms: -p.minutes * 60_000,
            })),
    ].filter((item) => !!item);
    const open = $penalties.filter((p) => !isAgreed(p));
    const side = mySide(enabled);
    // The app counted the cards itself, so typing is the exception
    const [fixing, setFixing] = useState(false);
    const typing = !fromHand || fixing;

    return (
        <Screen
            label="Found"
            skip={skip}
            onTap={() => setSkip(true)}
            onDismiss={() => close(clock)}
            head={
                <Total
                    icon={Flag}
                    title={headline}
                    caption={
                        result.total === result.hidden
                            ? hid
                            : iHid
                              ? "Your total"
                              : "Their total"
                    }
                    shown={shown}
                    sum={result}
                    after={
                        iHid ? `${questions} survived` : `After ${questions}`
                    }
                />
            }
            footer={
                <div className={sideBySide}>
                    <button
                        type="button"
                        className={actionClass}
                        aria-label={
                            clock.stoppedBy === undefined
                                ? "Play on: not found after all"
                                : undefined
                        }
                        onClick={() => {
                            if (undoFound()) writeRecords({ "q:bonus": null });
                        }}
                    >
                        Play on
                    </button>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => close(clock)}
                    >
                        <MapIcon aria-hidden className="size-4 shrink-0" />
                        Map
                    </button>
                    {enters && (
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={() => {
                                if (isKeptOpen(clock)) {
                                    setMissed(true);
                                    checks.current?.scrollIntoView({
                                        block: "center",
                                    });
                                    return;
                                }
                                saveResult({ bonusMinutes: bonus, percent });
                            }}
                        >
                            Save
                        </button>
                    )}
                </div>
            }
        >
            <div className="flex flex-col gap-4">
                <div ref={checks} className="flex flex-col gap-3 empty:hidden">
                    <KeptCheck clock={clock} missed={missed} />
                </div>
                <section
                    aria-label="Time bonus cards"
                    className="flex flex-col gap-2"
                >
                    <div className="flex min-h-11 items-center justify-between gap-2">
                        <h3 className="min-w-0 text-[15px] font-semibold">
                            Time bonus cards
                        </h3>
                        {fromHand && (
                            <button
                                type="button"
                                className={cn(
                                    actionClass,
                                    "shrink-0 text-[13px]",
                                )}
                                aria-expanded={fixing}
                                onClick={() => setFixing(!fixing)}
                            >
                                Change bonus
                            </button>
                        )}
                    </div>
                    {fromHand && <BonusCards hand={deck!.hand} />}
                    {enters && other !== null && (
                        <Note>
                            {other || "Another hider"} has the cards in the app,
                            and the minutes are filled in there.
                        </Note>
                    )}
                    {enters && typing && (
                        <>
                            <Minutes
                                label="Minutes on the cards in hand"
                                value={bonus}
                                onChange={(m) => write(m, percent)}
                            />
                            <Percent
                                value={percent}
                                onChange={(p) => write(bonus, p)}
                            />
                        </>
                    )}
                    {!enters && (
                        <div className="flex items-center gap-2">
                            <p className="min-w-0 flex-1 text-[15px]">
                                The hiders add them: {bonus} min
                                {percent > 0 && ` and ${percent}%`} so far
                            </p>
                            <button
                                type="button"
                                className={cn(
                                    actionClass,
                                    "shrink-0 whitespace-nowrap",
                                )}
                                onClick={() => setHere(true)}
                            >
                                Enter here
                            </button>
                        </div>
                    )}
                </section>
                {items.length > 0 && (
                    <ul className="flex flex-col divide-y border-y">
                        {items.map((item) => (
                            <li
                                key={item.key}
                                className="flex justify-between gap-3 py-2 text-[15px]"
                            >
                                <span className="min-w-0 break-words">
                                    {item.label}
                                </span>
                                <span className="shrink-0 font-semibold tabular-nums">
                                    {item.ms < 0 ? "−" : "+"}
                                    {formatClock(Math.abs(item.ms))}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
                {open.map((p) => (
                    <div key={p.id} className="flex flex-col gap-1">
                        <p className="text-[15px]">
                            {p.reason}, {p.minutes < 0 && "+"}
                            {Math.abs(p.minutes)} min
                        </p>
                        {agreedBy(p, side) ? (
                            <Note>
                                Waiting for the other side. It does not count
                                yet.
                            </Note>
                        ) : (
                            <PenaltyAnswer penalty={p} />
                        )}
                    </div>
                ))}
            </div>
        </Screen>
    );
};

/** Gold, silver and bronze, dark on light in both themes. */
const MEDALS = [
    "bg-[#f2c230] text-[#14202b]",
    "bg-[#c9d1d8] text-[#14202b]",
    "bg-[#d99a66] text-[#14202b]",
];

const Board = ({ result }: { result: Result }) => {
    const { rows, newBest } = leaderboard(useStore(results), result.id);
    const mine = useRef<HTMLLIElement>(null);
    // Braces: Chrome returns a promise, which is no clean-up
    useEffect(() => {
        mine.current?.scrollIntoView({ block: "nearest" });
    }, []);
    return (
        <>
            {newBest && (
                <p className="flow-pop mx-auto flex w-fit items-center gap-2 rounded-full bg-primary px-4 py-1 text-[17px] font-bold text-primary-foreground">
                    <Crown aria-hidden className="size-5" />
                    New best
                </p>
            )}
            <ol className="flex flex-col gap-1">
                {rows.map(({ result: r, rank, current }, i) => (
                    <li
                        key={r.id}
                        ref={current ? mine : undefined}
                        aria-current={current || undefined}
                        className={cn(
                            "flex min-h-12 items-center gap-3 rounded-md px-3",
                            current
                                ? "flow-drop bg-primary font-bold text-primary-foreground"
                                : "flow-rise border border-border",
                        )}
                        style={
                            current
                                ? undefined
                                : {
                                      animationDelay: `${Math.min(i, 8) * 0.07}s`,
                                  }
                        }
                    >
                        <span
                            className={cn(
                                "flex size-8 shrink-0 items-center justify-center rounded-full text-[20px] font-black tabular-nums",
                                MEDALS[rank - 1],
                            )}
                        >
                            {rank}
                        </span>
                        <span className="min-w-0 flex-1">
                            <span className="block truncate text-[15px]">
                                {r.team}
                            </span>
                            {r.names.length > 0 &&
                                joinNames(r.names) !== r.team && (
                                    <span className="block truncate text-[13px]">
                                        {joinNames(r.names)}
                                    </span>
                                )}
                        </span>
                        <span className="shrink-0 text-[17px] tabular-nums">
                            {formatClock(r.total)}
                        </span>
                    </li>
                ))}
            </ol>
        </>
    );
};

const PickNext = ({
    clock,
    onBack,
}: {
    clock: GameClock;
    onBack: () => void;
}) => {
    const list = useStore(players);
    const done = useStore(results);
    const [chosen, setChosen] = useState(() =>
        suggestNextHiders(
            list,
            done,
            clock.hiders.map((h) => h.clientId),
        ),
    );
    return (
        <Screen
            label="Next round"
            onDismiss={onBack}
            footer={
                <div className={sideBySide}>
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
                        disabled={!chosen.length}
                        onClick={() => {
                            endScreen.set("off");
                            nextRound(chosen);
                            setupScreen.set("open");
                        }}
                    >
                        Next round
                    </button>
                </div>
            }
        >
            <div className="flex flex-col gap-3">
                <h2 className="text-[22px] font-bold">Who hides next?</h2>
                <Note>Tap everyone who hides</Note>
                <div className="grid grid-cols-2 gap-2">
                    {list.map((p) => {
                        const on = chosen.includes(p.clientId);
                        return (
                            <button
                                key={p.clientId}
                                type="button"
                                aria-pressed={on}
                                className={cn(
                                    "min-h-14 min-w-0 truncate rounded-md border px-2 text-[17px] font-semibold",
                                    on
                                        ? "border-primary bg-primary text-primary-foreground"
                                        : "border-input",
                                )}
                                onClick={() =>
                                    setChosen(
                                        on
                                            ? chosen.filter(
                                                  (id) => id !== p.clientId,
                                              )
                                            : [...chosen, p.clientId],
                                    )
                                }
                            >
                                {p.name || "Unnamed"}
                            </button>
                        );
                    })}
                </div>
                <Note>
                    The questions and the hiding place are cleared. Results
                    stay.
                </Note>
            </div>
        </Screen>
    );
};

const Saved = ({ clock, result }: { clock: GameClock; result: Result }) => {
    const { inRoom, iHid, enabled, hid, headline, questions } = useRound(clock);
    const station = useStore(hider).station;
    const shownSpot = useStore(reveals).some(
        (r) => r.name === room.get()?.name,
    );
    const [picking, setPicking] = useState(() => endScreen.get() === "next");
    const [skip, setSkip] = useState(false);
    const wanted = useStore(endScreen);
    useEffect(() => {
        if (wanted === "next") setPicking(true);
    }, [wanted]);
    if (picking && inRoom) {
        return (
            <PickNext
                clock={clock}
                onBack={() => {
                    endScreen.set("open");
                    setPicking(false);
                }}
            />
        );
    }
    const leave = () => {
        close(clock);
        panel.set("map");
    };
    return (
        <Screen
            label="Leaderboard"
            skip={skip}
            onTap={() => setSkip(true)}
            onDismiss={leave}
            head={
                <Total
                    icon={Trophy}
                    title="Leaderboard"
                    caption={`${headline}. ${result.total === result.hidden ? hid : iHid ? "Your total" : "Their total"}`}
                    sum={result}
                    after={
                        iHid ? `${questions} survived` : `After ${questions}`
                    }
                />
            }
            footer={
                <div className={cn(sideBySide, "[&>button]:flex-auto")}>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={leave}
                    >
                        <MapIcon aria-hidden className="size-4 shrink-0" />
                        Map
                    </button>
                    {inRoom && iHid && enabled && station && (
                        <button
                            type="button"
                            className={actionClass}
                            aria-label={
                                shownSpot
                                    ? undefined
                                    : "Show our spot: where we hid"
                            }
                            disabled={shownSpot}
                            onClick={() => revealHiding()}
                        >
                            {shownSpot ? "Spot shown" : "Show our spot"}
                        </button>
                    )}
                    <button
                        type="button"
                        className={primaryClass}
                        onClick={() => {
                            if (inRoom) return setPicking(true);
                            endScreen.set("off");
                            nextRound(null);
                            openPage("share", "alone");
                        }}
                    >
                        Next round
                    </button>
                </div>
            }
        >
            <div className="flex flex-col gap-3">
                <Board result={result} />
                <BonusFix result={result}>
                    <EndGameOrShow />
                </BonusFix>
            </div>
        </Screen>
    );
};

export const EndScreen = ({ clock }: { clock: GameClock }) => {
    const result = savedResult(clock, useStore(results));
    return result ? (
        <Saved clock={clock} result={result} />
    ) : (
        <Count clock={clock} />
    );
};
