import { useStore } from "@nanostores/react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { BonusCards } from "@/components/deck/BonusCards";
import { BonusFix, Percent } from "@/components/game/BonusFix";
import { Minutes, PenaltyAnswer } from "@/components/game/ProposePenalty";
import { actionClass, primaryClass } from "@/components/hider/styles";
import {
    Crown,
    Map as MapIcon,
    MapPin,
    Trophy,
    Undo2,
} from "@/components/icons";
import { FoundCard } from "@/components/people/FoundCard";
import { peopleOf, Plate } from "@/components/people/Plate";
import { Note } from "@/components/share/parts";
import { panel } from "@/lib/appearance";
import {
    agreedBy,
    hidersText,
    hidesText,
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
import { endButtons, quietClass, Screen, Sparks } from "./Screen";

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

const Big = ({ children }: { children: ReactNode }) => (
    <p className="text-center font-clock text-[56px] leading-none">
        {children}
    </p>
);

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
        // Alone as a seeker, those entered by hand are not counted as asked
        questions:
            !count && !inRoom && !iHid
                ? ""
                : `${iHid ? "" : "after "}${count} ${count === 1 ? "question" : "questions"}${iHid ? " survived" : ""}`,
        headline:
            clock.stoppedBy !== undefined
                ? "Round ended"
                : iHid
                  ? "They found you"
                  : "Found",
        was: iHid
            ? "You were hidden"
            : `${hidersText(clock)} ${hidesText(hidersText(clock)).endsWith(" hide") ? "were" : "was"} hidden`,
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
    const { iHid, inRoom, was, questions, enabled } = useRound(clock);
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
    const shown = useCountUp(result.hidden, skip);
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

    // The hiding time above already leaves these out
    const late = $asks
        .map((ask) => ({
            key: `late-${ask.key}`,
            label: `Late answer, ${ask.label}`,
            ms: hidingTime(clock, [ask], $replies, [], gameNow(), rules).late,
        }))
        .filter((l) => l.ms >= 1000);
    const lines = $penalties
        .filter((p) => isAgreed(p) && p.minutes > 0)
        .map((p) => ({
            key: p.id,
            label: p.reason,
            ms: p.minutes * 60_000,
        }));
    const open = $penalties.filter((p) => !isAgreed(p));
    const side = mySide(enabled);
    // As shown, in whole seconds, the parts add up to the total
    const whole = (ms: number) => Math.floor(ms / 1000) * 1000;
    const plain = result.bonus - result.share;
    const off =
        result.total > 0
            ? whole(result.total) -
              whole(result.hidden) -
              plain -
              whole(result.share) +
              lines.reduce((sum, line) => sum + whole(line.ms), 0)
            : 0;
    const share = whole(result.share) + (percent > 0 ? off : 0);
    if (!percent && lines.length) lines[0].ms = whole(lines[0].ms) - off;
    const delay = (i: number) => ({ animationDelay: `${1.6 + i * 0.35}s` });

    return (
        <Screen
            label="Found"
            skip={skip}
            onTap={() => setSkip(true)}
            onDismiss={() => close(clock)}
            footer={
                <>
                    {/* Here, as the cards above it may be many */}
                    {result.total !== result.hidden && (
                        <div
                            className="flow-pop flex items-center justify-between gap-3 pb-3"
                            style={delay(lines.length + 1)}
                        >
                            <p className="min-w-0 text-[17px] font-semibold leading-tight">
                                Total
                                {result.bonus > 0 && (
                                    <span className="block text-[13px] font-normal tabular-nums text-muted-foreground">
                                        with {formatClock(plain + share)} bonus
                                    </span>
                                )}
                            </p>
                            <p className="shrink-0 font-clock text-[min(44px,12vw)] leading-none">
                                {formatClock(result.total)}
                            </p>
                        </div>
                    )}
                    <div className={endButtons}>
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
                                    saveResult({
                                        bonusMinutes: bonus,
                                        percent,
                                    });
                                }}
                            >
                                Save
                            </button>
                        )}
                    </div>
                </>
            }
        >
            <Sparks />
            <div className="flex flex-col gap-3">
                <div className="relative pt-2">
                    <FoundCard
                        people={peopleOf({
                            team: hidersText(clock),
                            names: clock.hiders
                                .map((h) => h.name)
                                .filter(Boolean),
                        })}
                        words={
                            clock.stoppedBy !== undefined
                                ? ["Round", "ended"]
                                : [
                                      clock.hiders.length > 1
                                          ? "Hiders"
                                          : "Hider",
                                      "found!",
                                  ]
                        }
                        time={formatClock(shown)}
                    />
                    <span className="absolute right-0 top-0">
                        <RulesIcon section="results" />
                    </span>
                </div>
                <p className="text-center text-[15px]">
                    {was}
                    {questions && (
                        <span className="block text-muted-foreground">
                            {questions}
                        </span>
                    )}
                </p>
                <button
                    type="button"
                    className={cn(quietClass, "-my-2")}
                    onClick={() => {
                        if (undoFound()) writeRecords({ "q:bonus": null });
                    }}
                >
                    <Undo2 aria-hidden className="size-4 shrink-0" />
                    {clock.stoppedBy === undefined
                        ? "Tapped by mistake? Let the clock run on"
                        : "Stopped by mistake? Play on"}
                </button>
                <div
                    ref={checks}
                    className="flow-rise flex flex-col gap-3 empty:hidden"
                    style={delay(0)}
                >
                    <KeptCheck clock={clock} missed={missed} />
                </div>
                <div
                    className="flow-rise rounded-xl border-2 border-primary p-3"
                    style={delay(0)}
                >
                    <p className="pb-1 text-[15px] font-semibold">
                        Time bonus cards
                    </p>
                    {enters ? (
                        <div className="flex flex-col gap-2">
                            {fromHand && <BonusCards hand={deck!.hand} />}
                            {other !== null && (
                                <Note>
                                    {other || "Another hider"} has the cards in
                                    the app, and the minutes are filled in
                                    there.
                                </Note>
                            )}
                            <Minutes
                                label="Minutes on the cards in hand"
                                value={bonus}
                                onChange={(m) => write(m, percent)}
                            />
                            <Percent
                                value={percent}
                                onChange={(p) => write(bonus, p)}
                            />
                        </div>
                    ) : (
                        <div className="flex items-center gap-2">
                            <p className="min-w-0 flex-1 text-[15px]">
                                The hiders add them.{" "}
                                <span className="whitespace-nowrap">
                                    So far {bonus} min
                                    {percent > 0 && ` and ${percent}%`}
                                </span>
                            </p>
                            <button
                                type="button"
                                className={cn(actionClass, "shrink-0")}
                                onClick={() => setHere(true)}
                            >
                                Enter here
                            </button>
                        </div>
                    )}
                </div>
                {result.factor !== 1 && (
                    <p
                        className="flow-rise flex justify-between gap-3 text-[15px] font-semibold"
                        style={delay(0.5)}
                    >
                        <span>Tiny Home: bonus x {result.factor}</span>
                        <span className="shrink-0 tabular-nums">
                            {formatClock(
                                result.bonus -
                                    result.share -
                                    gainMs(result.gains),
                            )}
                        </span>
                    </p>
                )}
                {percent > 0 && (
                    <p
                        className="flow-rise flex justify-between gap-3 text-[15px] font-semibold"
                        style={delay(0.6)}
                    >
                        <span>
                            {percent}% of {formatClock(result.hidden)}
                        </span>
                        <span className="shrink-0 tabular-nums">
                            +{formatClock(share)}
                        </span>
                    </p>
                )}
                {result.gains.map((gain, i) => (
                    <p
                        key={i}
                        className="flow-rise text-[15px] font-semibold"
                        style={delay(0.7)}
                    >
                        +{gain.minutes} min, {gain.reason}
                    </p>
                ))}
                {late.length > 0 && (
                    <ul className="flex flex-col">
                        {late.map((line) => (
                            <li
                                key={line.key}
                                className="flex justify-between gap-3 py-1 text-[15px] text-muted-foreground"
                            >
                                <span className="min-w-0 break-words">
                                    {line.label}
                                </span>
                                <span className="shrink-0 tabular-nums">
                                    {formatClock(line.ms)} not counted
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
                {lines.length > 0 && (
                    <ul className="flex flex-col">
                        {lines.map((line, i) => (
                            <li
                                key={line.key}
                                className="flow-rise flex justify-between gap-3 py-1 text-[15px]"
                                style={delay(i + 1)}
                            >
                                <span className="min-w-0 break-words">
                                    {line.label}
                                </span>
                                <span className="shrink-0 tabular-nums">
                                    -{formatClock(line.ms)}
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
            <ol className="flex flex-col gap-2">
                {rows.map(({ result: r, rank, current }, i) => (
                    <li
                        key={r.id}
                        ref={current ? mine : undefined}
                        aria-current={current || undefined}
                        className={cn(
                            "rounded-[5px]",
                            // An edge and a word, not only a colour
                            current
                                ? "flow-drop outline outline-[3px] outline-offset-2 outline-foreground"
                                : "flow-rise",
                        )}
                        style={
                            current
                                ? undefined
                                : {
                                      animationDelay: `${Math.min(i, 8) * 0.07}s`,
                                  }
                        }
                    >
                        <Plate
                            place={rank}
                            time={formatClock(r.total)}
                            of={r}
                            note={
                                current
                                    ? "This round"
                                    : r.names.length > 0 &&
                                      joinNames(r.names) !== r.team &&
                                      joinNames(r.names)
                            }
                        />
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
                <div className={endButtons}>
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
            footer={
                <div className={endButtons}>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={leave}
                    >
                        <MapIcon
                            aria-hidden
                            className="size-4 shrink-0 max-[359px]:hidden"
                        />
                        Map
                    </button>
                    {inRoom && iHid && enabled && station && (
                        <button
                            type="button"
                            className={cn(actionClass, "text-[13px]")}
                            disabled={shownSpot}
                            onClick={() => revealHiding()}
                        >
                            <MapPin
                                aria-hidden
                                className="size-4 shrink-0 max-[359px]:hidden"
                            />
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
            <Sparks />
            <div className="flex min-h-full flex-col gap-3">
                <h2 className="flex items-center justify-center gap-2 pt-2 font-show text-[24px]">
                    <Trophy aria-hidden className="size-7 shrink-0" />
                    Leaderboard
                    <RulesIcon section="results" />
                </h2>
                <p className="text-center text-[15px]">
                    {headline}. {hid}
                </p>
                <Big>{formatClock(result.total)}</Big>
                <p className="text-center text-[13px] text-muted-foreground">
                    {questions}
                </p>
                <Board result={result} />
                <BonusFix result={result} />
                <div className="mt-auto">
                    <EndGameOrShow />
                </div>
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
