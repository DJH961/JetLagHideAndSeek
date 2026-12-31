/** The page "End or leave": every way out, each of which asks again. */
import { useStore } from "@nanostores/react";
import {
    CirclePlay,
    Flag,
    LogOut,
    type LucideIcon,
    RotateCcw,
    Trophy,
    X,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { useClockText } from "@/components/game/GameStrip";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { NewRoundSheet } from "@/components/NewRound";
import { Sheet } from "@/components/share/parts";
import { Heading, Pair, Row, Rows } from "@/components/tabs/parts";
import { oldQuestions } from "@/lib/game/clearing";
import {
    endGame,
    endWithoutRound,
    savedResult,
    stopRound,
} from "@/lib/game/clock";
import {
    endScreen,
    finalScreen,
    newRound,
    resetGames,
    setupScreen,
} from "@/lib/game/flow";
import { gameClock, gameOver, results } from "@/lib/game/ledger";
import type { GameClock } from "@/lib/game/model";
import { openPage, resetPages } from "@/lib/panelPages";
import {
    leaveRoom,
    room,
    roomStatus,
    startNewRound,
} from "@/lib/share/roomSession";
import { tidyUp } from "@/lib/tidy";

interface Way {
    icon: LucideIcon;
    name: string;
    /** What it does, in the list and in the question. */
    what: string;
    ask: string;
    /** More than the list says. */
    more?: string;
    yes: string;
    run: () => void;
}

const Confirm = ({ way, onClose }: { way: Way; onClose: () => void }) => (
    <Sheet label={way.name} onDismiss={onClose}>
        <h2 className="text-[17px] font-semibold">{way.ask}</h2>
        <p className="text-[15px]">{way.more ?? `${way.what}.`}</p>
        <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
            <button type="button" className={actionClass} onClick={onClose}>
                Cancel
            </button>
            <button
                type="button"
                className={primaryClass}
                onClick={() => {
                    way.run();
                    onClose();
                }}
            >
                {way.yes}
            </button>
        </div>
    </Sheet>
);

/** Asks, and what happens to the questions if there are any. */
export const LeaveSheet = ({ onClose }: { onClose: () => void }) => {
    const count = useStore(oldQuestions);
    const gone = useStore(roomStatus).state === "gone";
    const leave = (clear: boolean) => () => {
        onClose();
        leaveRoom();
        resetPages("share");
        // Without the room this is for this phone only
        if (clear) startNewRound();
    };
    return (
        <Sheet label="Leave the room" onDismiss={onClose}>
            <h2 className="text-[17px] font-semibold">
                {count
                    ? "Leave and clear the old questions?"
                    : "Leave the room?"}
            </h2>
            <p className="text-[15px]">
                {count
                    ? `${count === 1 ? "1 question is" : `${count} questions are`} left on this phone.${gone ? "" : " The room keeps them for the others."}`
                    : `${gone ? "" : "The others play on. "}The map stays on this phone.`}
            </p>
            <Pair>
                {count > 0 ? (
                    <>
                        <button
                            type="button"
                            className={actionClass}
                            onClick={onClose}
                        >
                            Stay
                        </button>
                        <button
                            type="button"
                            className={actionClass}
                            onClick={leave(false)}
                        >
                            Leave, keep
                        </button>
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={leave(true)}
                        >
                            Leave, clear
                        </button>
                    </>
                ) : (
                    <>
                        <button
                            type="button"
                            className={actionClass}
                            onClick={onClose}
                        >
                            Stay
                        </button>
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={leave(false)}
                        >
                            Leave
                        </button>
                    </>
                )}
            </Pair>
        </Sheet>
    );
};

const WayRow = ({ way, onAsk }: { way: Way; onAsk: (way: Way) => void }) => (
    <Row
        icon={way.icon}
        title={way.name}
        hint={way.what}
        onClick={() => onAsk(way)}
    />
);

const RunningRound = ({
    clock,
    onAsk,
}: {
    clock: GameClock;
    onAsk: (way: Way) => void;
}) => {
    const { phase, text } = useClockText(clock);
    const time = text.match(/\d+(:\d+)+/)?.[0];
    return (
        <>
            <WayRow
                onAsk={onAsk}
                way={{
                    icon: X,
                    name: "Give up this round",
                    what: "It does not count",
                    ask: "Give up this round?",
                    more: "It does not count. Its questions, answers and hiding place are deleted, and a new round can start.",
                    yes: "Give up round",
                    run: () => {
                        newRound();
                        if (room.get()) return setupScreen.set("open");
                        resetPages("share");
                        openPage("share", "alone");
                    },
                }}
            />
            {/* Nobody has hidden yet while the hiding time runs */}
            {phase === "seeking" && (
                <WayRow
                    onAsk={onAsk}
                    way={{
                        icon: Flag,
                        name: "Count it until now",
                        what: `As if found${time ? ` after ${time}` : " now"}`,
                        ask: "Stop here and count the round?",
                        more: "As if found now. Bonus cards and leaderboard follow.",
                        yes: "Count and stop",
                        run: stopRound,
                    }}
                />
            )}
        </>
    );
};

export const EndPage = () => {
    const inRoom = !!useStore(room);
    const gone = useStore(roomStatus).state === "gone";
    const clock = useStore(gameClock);
    const done = useStore(results);
    const saved = !!savedResult(clock, done);
    const over = useStore(gameOver);
    const [way, setWay] = useState<Way | null>(null);
    const [asking, setAsking] = useState<"round" | "leave" | null>(null);
    const running = !!clock && clock.foundAt === null;
    // A round which was found is saved or dropped first
    const canEnd = running || saved || (!clock && done.length > 0);
    const forAll = inRoom ? ", for everybody" : "";

    const group = (title: string, rows: ReactNode) => (
        <>
            <Heading>{title}</Heading>
            <Rows label={title}>{rows}</Rows>
        </>
    );

    return (
        <>
            {clock &&
                !gone &&
                group(
                    `This round${forAll}`,
                    running ? (
                        <RunningRound clock={clock} onAsk={setWay} />
                    ) : (
                        <Row
                            icon={CirclePlay}
                            title="Start a new round"
                            hint={
                                saved
                                    ? "Results stay"
                                    : "This one is not saved yet"
                            }
                            onClick={() =>
                                saved && inRoom
                                    ? endScreen.set("next")
                                    : setAsking("round")
                            }
                        />
                    ),
                )}
            {!gone &&
                group(
                    `The game${forAll}`,
                    <>
                        {over ? (
                            <Row
                                icon={Trophy}
                                title="Final result"
                                hint="The game is over. You can still go on"
                                onClick={() => finalScreen.set(true)}
                            />
                        ) : (
                            canEnd && (
                                <WayRow
                                    onAsk={setWay}
                                    way={{
                                        icon: Trophy,
                                        name: "End the whole game",
                                        what: "Straight to the final result",
                                        ask: "End the whole game?",
                                        more: `${running ? "This round does not count. " : ""}${inRoom ? "All phones show" : "You see"} the winner after ${done.length} ${done.length === 1 ? "round" : "rounds"}.${running ? "" : " Nothing is deleted, and you can still go on."}`,
                                        yes: "End whole game",
                                        run: () => {
                                            if (running) endWithoutRound();
                                            else endGame();
                                            finalScreen.set(true);
                                        },
                                    }}
                                />
                            )
                        )}
                        <WayRow
                            onAsk={setWay}
                            way={{
                                icon: RotateCcw,
                                name: "Start a new game",
                                what: "Clears questions and results",
                                ask: "Start a new game?",
                                more: "Questions, results and curses go for good. The area, house rules and players stay.",
                                yes: "New game",
                                run: () => {
                                    resetGames();
                                    resetPages("share");
                                    void tidyUp();
                                },
                            }}
                        />
                    </>,
                )}
            {inRoom &&
                group(
                    "Only you",
                    <Row
                        icon={LogOut}
                        title="Leave the room"
                        hint={
                            gone
                                ? "Leaving keeps the map"
                                : "The others play on"
                        }
                        onClick={() => setAsking("leave")}
                    />,
                )}
            {way && <Confirm way={way} onClose={() => setWay(null)} />}
            {asking === "round" && (
                <NewRoundSheet onClose={() => setAsking(null)} />
            )}
            {asking === "leave" && (
                <LeaveSheet onClose={() => setAsking(null)} />
            )}
        </>
    );
};
