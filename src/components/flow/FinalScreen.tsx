/** The end of the whole game: who won, the ranking and every round. */
import { useStore } from "@nanostores/react";
import { Crown, Trophy } from "lucide-react";
import { useState } from "react";

import { actionClass, primaryClass } from "@/components/hider/styles";
import { Note, Sheet } from "@/components/share/parts";
import { continueGame, endGame, joinNames } from "@/lib/game/clock";
import { finalScreen, resetGames, see } from "@/lib/game/flow";
import { gameOver, results } from "@/lib/game/ledger";
import { bestResults, formatClock } from "@/lib/game/model";
import { room } from "@/lib/share/roomSession";
import { tidyUp } from "@/lib/tidy";
import { cn } from "@/lib/utils";

import { Screen, sideBySide, Sparks } from "./Screen";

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
                    <div className={sideBySide}>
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
                <div className={sideBySide}>
                    <button
                        type="button"
                        className={actionClass}
                        aria-label="Play on: not over yet"
                        onClick={() => {
                            continueGame();
                            finalScreen.set(false);
                        }}
                    >
                        Play on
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
            <div className="flex flex-col gap-3">
                <h2 className="flex items-center justify-center gap-2 pt-2 text-[28px] font-black">
                    <Trophy aria-hidden className="size-7 shrink-0" />
                    Final result
                </h2>
                {!top && (
                    <p className="text-center text-[15px]">
                        No round was counted.
                    </p>
                )}
                {top && (
                    <div className="relative rounded-md bg-primary p-4 text-center text-primary-foreground">
                        <Sparks />
                        <Crown aria-hidden className="mx-auto size-9" />
                        <p className="break-words text-[28px] font-black leading-tight">
                            {joinNames(winners.map((r) => r.team))}
                        </p>
                        <p className="text-[15px]">
                            {winners.length > 1 ? "share the win" : "won"} with
                        </p>
                        <p className="text-[40px] font-black leading-none tabular-nums">
                            {formatClock(top.total)}
                        </p>
                    </div>
                )}
                <div className={cn(!top && "hidden")}>
                    <h3 className="pb-1 text-[15px] font-semibold">
                        Ranking by longest round
                    </h3>
                    <ol className="divide-y divide-border">
                        {ranking.map((r) => (
                            <li
                                key={r.team}
                                className="flex min-h-11 items-center gap-3 text-[15px]"
                            >
                                <span className="w-6 shrink-0 text-center font-black tabular-nums">
                                    {1 +
                                        ranking.filter((x) => x.total > r.total)
                                            .length}
                                </span>
                                <span className="min-w-0 flex-1 break-words">
                                    {r.team}
                                </span>
                                <span className="shrink-0 font-semibold tabular-nums">
                                    {formatClock(r.total)}
                                </span>
                            </li>
                        ))}
                    </ol>
                </div>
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
                    <div className={sideBySide}>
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
