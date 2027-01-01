/** The end of the whole game: who won, the ranking and every round. */
import { useStore } from "@nanostores/react";
import { useState } from "react";

import { actionClass, primaryClass } from "@/components/hider/styles";
import { Trophy } from "@/components/icons";
import { Confetti, peopleOf, Plate } from "@/components/people/Plate";
import { Portraits } from "@/components/people/Portrait";
import { Note, Sheet } from "@/components/share/parts";
import { continueGame, endGame, hidesText, joinNames } from "@/lib/game/clock";
import { finalScreen, resetGames, see } from "@/lib/game/flow";
import { gameOver, results } from "@/lib/game/ledger";
import { bestResults, formatClock } from "@/lib/game/model";
import { room } from "@/lib/share/roomSession";
import { tidyUp } from "@/lib/tidy";
import { cn } from "@/lib/utils";

import { endButtons, Screen } from "./Screen";

/** Asks first, as it counts for everybody. */
export const EndGameButton = ({ className }: { className?: string }) => {
    const [asking, setAsking] = useState(false);
    const inRoom = !!useStore(room);
    const count = useStore(results).length;
    return (
        <>
            <button
                type="button"
                className={cn(actionClass, className)}
                onClick={() => setAsking(true)}
            >
                End game
            </button>
            {asking && (
                <Sheet label="End the game" onDismiss={() => setAsking(false)}>
                    <h2 className="text-[17px] font-semibold">
                        End the game{inRoom ? " for everyone" : ""}?
                    </h2>
                    <Note>
                        {inRoom ? "All phones show" : "You see"} the winner
                        after {count} {count === 1 ? "round" : "rounds"}.
                        Nothing is deleted, and you can still go on.
                    </Note>
                    <div className={endButtons}>
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => setAsking(false)}
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={() => {
                                setAsking(false);
                                endGame();
                                finalScreen.set(true);
                            }}
                        >
                            End game
                        </button>
                    </div>
                </Sheet>
            )}
        </>
    );
};

/** Beside the results: ends the game, or shows how it ended. */
export const EndGameOrShow = () => {
    const over = useStore(gameOver);
    return over ? (
        <button
            type="button"
            className={cn(actionClass, "text-[13px]")}
            onClick={() => finalScreen.set(true)}
        >
            <Trophy aria-hidden className="size-4" />
            Final result
        </button>
    ) : (
        <EndGameButton className="text-[13px]" />
    );
};

export const FinalScreen = () => {
    const over = useStore(gameOver);
    const all = useStore(results);
    const inRoom = !!useStore(room);
    const [fresh, setFresh] = useState(false);
    const ranking = bestResults(all);
    const top = ranking[0];
    const winners = ranking.filter((r) => r.total === top?.total);
    const people = [...new Set(winners.flatMap(peopleOf))];
    // "Ann and Ben win"
    const several = !!top && hidesText(top.team).endsWith(" hide");
    const rounds = [...all].sort((a, b) => a.at - b.at);
    const close = () => {
        if (over) see({ over: over.at });
        finalScreen.set(false);
    };
    return (
        <Screen
            label="Final result"
            onDismiss={close}
            footer={
                <div className={endButtons}>
                    <button
                        type="button"
                        className={cn(actionClass, "text-[13px]")}
                        onClick={() => {
                            continueGame();
                            finalScreen.set(false);
                        }}
                    >
                        Not over yet
                    </button>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => setFresh(true)}
                    >
                        New game
                    </button>
                    <button
                        type="button"
                        className={primaryClass}
                        onClick={close}
                    >
                        Close
                    </button>
                </div>
            }
        >
            {top && <Confetti name={people[0]} />}
            <div className="flex flex-col gap-4">
                {!top && (
                    <>
                        <h2 className="flex items-center justify-center gap-2 pt-2 font-show text-[26px]">
                            <Trophy aria-hidden className="size-7 shrink-0" />
                            Final result
                        </h2>
                        <p className="text-center text-[15px]">
                            No round was counted.
                        </p>
                    </>
                )}
                {top && (
                    <div className="flow-pop flex flex-col items-center pt-5 text-center">
                        <Portraits
                            names={people}
                            className={cn(
                                "h-[190px] rounded-t-lg",
                                people.length === 2 ? "w-[260px]" : "w-[190px]",
                            )}
                        />
                        <h2 className="flex w-full max-w-[323px] flex-col gap-1 rounded-md bg-white dark:bg-[#e9eaeb] px-3 pb-3 pt-2.5 text-[#1f2e3e]">
                            <span className="break-words text-[17px] font-semibold leading-tight">
                                {joinNames(winners.map((r) => r.team))}
                            </span>
                            <span className="font-show text-[50px] font-black leading-none">
                                {winners.length > 1 || several
                                    ? "Win!"
                                    : "Wins!"}
                            </span>
                            <span className="font-clock text-[30px] leading-tight">
                                {formatClock(top.total)}
                            </span>
                        </h2>
                    </div>
                )}
                {ranking.length > winners.length && (
                    <ol
                        aria-label="Ranking by longest round"
                        className="flex flex-col gap-2"
                    >
                        {ranking.slice(winners.length).map((r) => (
                            <li key={r.team}>
                                <Plate
                                    place={
                                        1 +
                                        ranking.filter((x) => x.total > r.total)
                                            .length
                                    }
                                    time={formatClock(r.total)}
                                    of={r}
                                />
                            </li>
                        ))}
                    </ol>
                )}
                <div className={cn(!top && "hidden")}>
                    <h3 className="pb-1 text-[15px] font-semibold">
                        All rounds
                    </h3>
                    <ol className="divide-y divide-border">
                        {rounds.map((r, i) => (
                            <li
                                key={r.id}
                                className="flex min-h-11 items-center gap-3 text-[15px]"
                            >
                                <span className="w-6 shrink-0 text-center tabular-nums text-muted-foreground">
                                    {i + 1}
                                </span>
                                <span className="min-w-0 flex-1 break-words">
                                    {r.team}
                                    <span className="block text-[13px] text-muted-foreground">
                                        Hidden {formatClock(r.hidden)}
                                    </span>
                                </span>
                                <span className="shrink-0 tabular-nums">
                                    {formatClock(r.total)}
                                </span>
                            </li>
                        ))}
                    </ol>
                </div>
            </div>
            {fresh && (
                <Sheet label="New game" onDismiss={() => setFresh(false)}>
                    <h2 className="text-[17px] font-semibold">
                        Start a new game{inRoom ? " for everyone" : ""}?
                    </h2>
                    <Note>
                        Questions, results and curses go for good. The area,
                        house rules and players stay.
                    </Note>
                    <div className={endButtons}>
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => setFresh(false)}
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={() => {
                                resetGames();
                                void tidyUp();
                            }}
                        >
                            New game
                        </button>
                    </div>
                </Sheet>
            )}
        </Screen>
    );
};
