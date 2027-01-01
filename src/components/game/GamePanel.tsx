/** The round on top of the Game tab: who hides, and what can be done now. */
import { useStore } from "@nanostores/react";
import { useState } from "react";

import { EndGameOrShow } from "@/components/flow/FinalScreen";
import { actionClass, primaryClass } from "@/components/hider/styles";
import {
    CirclePause,
    CircleSlash,
    ClipboardCheck,
    Coffee,
    FastForward,
    Flag,
    HiderIcon,
    type LucideIcon,
    Play,
    Plus,
    Trophy,
} from "@/components/icons";
import { peopleOf } from "@/components/people/Plate";
import { Portraits } from "@/components/people/Portrait";
import { Sheet } from "@/components/share/parts";
import { PlayerMarkers } from "@/components/tabs/markers";
import { Pair, Row, Rows, Sign } from "@/components/tabs/parts";
import {
    addHidingTime,
    hidersText,
    hidesText,
    pauseGame,
    restGame,
    resultTimes,
    resumeGame,
    savedResult,
    startSeekingNow,
    undoFound,
} from "@/lib/game/clock";
import { raiseFlag } from "@/lib/game/flags";
import {
    agreementState,
    endScreen,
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
    houseRules,
    penalties,
    replies,
    results,
    roundPlan,
    writeRecords,
} from "@/lib/game/ledger";
import { formatClock, type GameClock, type Result } from "@/lib/game/model";
import { needsYou } from "@/lib/game/needsYou";
import { standstill } from "@/lib/game/resting";
import { hider } from "@/lib/hider";
import { openPage } from "@/lib/panelPages";
import { players } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { teamText } from "@/lib/team";

import { BonusFix } from "./BonusFix";
import { FoundButton } from "./FoundButton";
import { useClockText } from "./GameStrip";
import { LateClock } from "./LateClock";

const seekText = (names: string[]) =>
    names.length
        ? `${teamText(names)} ${names.length === 1 ? "seeks" : "seek"}`
        : undefined;

/** The names of those who do not hide in this round. */
const useSeekers = (hiderIds?: string[]) =>
    useStore(players)
        .filter((p) =>
            hiderIds ? !hiderIds.includes(p.clientId) : p.role !== "hider",
        )
        .map((p) => p.name || "Unnamed");

/** In a room the round starts from the set-up. */
const Before = () => {
    const list = useStore(players);
    const ids = useStore(roundPlan)?.hiders ?? [];
    const what = useStore(setupNow);
    const { ready } = agreementState(list, ids, useStore(agreements), what);
    const number = useStore(results).length + 1;
    const hiding = list
        .filter((p) => ids.includes(p.clientId))
        .map((p) => p.name || "Unnamed");
    const seekers = useSeekers(ids);
    return (
        <Sign
            icon={ClipboardCheck}
            title={`Round ${number} has not started`}
            sub={
                hiding.length
                    ? hidesText(teamText(hiding))
                    : "Nobody was chosen to hide yet"
            }
            right={
                hiding.length > 0 && (
                    <>
                        <PlayerMarkers names={hiding} role="hider" max={2} />
                        <PlayerMarkers names={seekers} max={2} />
                    </>
                )
            }
        >
            <Pair>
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
                        Start round
                    </button>
                )}
            </Pair>
        </Sign>
    );
};

/** Both kinds of standstill, which are for everybody. */
const PauseButton = () => {
    const [asking, setAsking] = useState(false);
    const start = (how: () => void) => () => {
        how();
        setAsking(false);
    };
    return (
        <>
            <button
                type="button"
                className={actionClass}
                onClick={() => setAsking(true)}
            >
                <CirclePause aria-hidden className="size-4" />
                Pause
            </button>
            {asking && (
                <Sheet label="Pause" onDismiss={() => setAsking(false)}>
                    <h2 className="text-[17px] font-semibold">
                        Stop the time for everybody?
                    </h2>
                    <div className="-mx-4 !basis-[calc(100%+2rem)]">
                        <Rows>
                            <Row
                                icon={CirclePause}
                                strong
                                title="Pause all"
                                hint="Nobody asks or answers"
                                onClick={start(pauseGame)}
                            />
                            <Row
                                icon={Coffee}
                                strong
                                title="Rest"
                                hint="Nobody may plan or look things up either"
                                onClick={start(restGame)}
                            />
                        </Rows>
                    </div>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => setAsking(false)}
                    >
                        Keep playing
                    </button>
                </Sheet>
            )}
        </>
    );
};

const EndHidingTime = () => {
    const [asking, setAsking] = useState(false);
    const close = () => setAsking(false);
    return (
        <>
            <button
                type="button"
                className={actionClass}
                onClick={() => setAsking(true)}
            >
                <FastForward
                    aria-hidden
                    className="size-4 shrink-0 max-[359px]:hidden"
                />
                End early
            </button>
            {asking && (
                <Sheet label="End hiding time" onDismiss={close}>
                    <h2 className="text-[17px] font-semibold">
                        End the hiding time now?
                    </h2>
                    <p className="text-[15px]">
                        {room.get() ? "It ends for everybody. " : ""}The seekers
                        can ask questions at once.
                    </p>
                    <Pair>
                        <button
                            type="button"
                            className={actionClass}
                            onClick={close}
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={() => {
                                close();
                                if (startSeekingNow()) {
                                    raiseFlag("seek", {
                                        title: "Hiding time ended early",
                                    });
                                }
                            }}
                        >
                            End hiding time
                        </button>
                    </Pair>
                </Sheet>
            )}
        </>
    );
};

const HidingButtons = ({ clock }: { clock: GameClock }) => (
    <>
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
            <Plus aria-hidden className="size-4" />
            10 min
        </button>
        <EndHidingTime />
    </>
);

const State = ({ icon: Icon, text }: { icon: LucideIcon; text: string }) => (
    <p
        role="status"
        className="flex items-center gap-2 px-1.5 py-1 text-[13px]"
    >
        <Icon aria-hidden className="size-4 shrink-0" />
        <span className="min-w-0">{text}</span>
    </p>
);

const Running = ({ clock }: { clock: GameClock }) => {
    // The strip above the map has the time already
    const { phase, paused, Icon } = useClockText(clock);
    const pause = useStore(standstill);
    const { xVeto } = useStore(houseRules);
    const hiding = useStore(hider).enabled;
    const seekers = useSeekers();
    // What waits comes first
    const calm = useStore(needsYou).count > 0;
    const state = paused
        ? pause?.kind === "rest"
            ? "Rest: nobody asks, answers or plans"
            : "Paused: nobody asks or answers"
        : phase === "hiding"
          ? "Questions start after the hiding time"
          : null;
    return (
        <Sign
            {...(hidersText(clock) === "Hiders"
                ? { icon: HiderIcon }
                : {
                      disc: (
                          <Portraits
                              names={peopleOf({
                                  team: clock.team,
                                  names: clock.hiders
                                      .map((h) => h.name)
                                      .filter(Boolean),
                              })}
                              className="ml-1 size-10 rounded border-2 border-white"
                          />
                      ),
                  })}
            title={hidesText(hidersText(clock))}
            sub={seekText(seekers)}
            right={seekers.length > 0 && <PlayerMarkers names={seekers} />}
        >
            {state && <State icon={Icon} text={state} />}
            <LateClock className="pl-1.5" />
            {phase === "hiding" && xVeto && hiding && (
                <State
                    icon={CircleSlash}
                    text="You start with a Veto in your hand"
                />
            )}
            <Pair>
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
                    <PauseButton />
                )}
                {phase === "hiding" && <HidingButtons clock={clock} />}
                {phase === "seeking" && !paused && (
                    <FoundButton
                        className={calm ? actionClass : primaryClass}
                        label="Found them"
                    />
                )}
            </Pair>
        </Sign>
    );
};

/** Found or stopped, and not saved yet. */
const Finish = ({ clock }: { clock: GameClock }) => {
    useStore(asks);
    useStore(replies);
    useStore(penalties);
    const typed = useStore(bonusEntry);
    const bonus = typed?.round === clock.hidingFrom ? typed.minutes : 0;
    const wasFound = clock.stoppedBy === undefined;
    return (
        <Sign
            icon={Flag}
            title={`${hidersText(clock)} ${wasFound ? "found" : "stopped"} after ${formatClock(resultTimes(clock, bonus).hidden)}`}
            sub="Not saved yet"
        >
            <Pair>
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => {
                        if (!undoFound()) return;
                        writeRecords({ "q:bonus": null });
                        raiseFlag("unfound", {
                            title: wasFound
                                ? "Not found yet"
                                : "The round goes on",
                            detail: "The clock runs again",
                        });
                    }}
                >
                    {wasFound ? "Not found yet" : "Go on playing"}
                </button>
                <button
                    type="button"
                    className={primaryClass}
                    onClick={() => endScreen.set("open")}
                >
                    <Flag aria-hidden className="size-4" />
                    End screen
                </button>
            </Pair>
        </Sign>
    );
};

const Saved = ({ result }: { result: Result }) => (
    <Sign
        icon={Trophy}
        title={`${result.team}, ${formatClock(result.total)}`}
        sub="Round over, result saved"
    >
        <Pair>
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
                onClick={() => {
                    if (room.get()) return endScreen.set("next");
                    nextRound(null);
                    openPage("share", "alone");
                }}
            >
                Next round
            </button>
        </Pair>
        <BonusFix result={result}>
            <EndGameOrShow />
        </BonusFix>
        <p className="px-1.5 py-1 text-[13px] text-muted-foreground">
            Plan the next hiding place for up to 10 minutes.
        </p>
    </Sign>
);

/** Nothing without a room and a clock. */
export const GamePanel = () => {
    const clock = useStore(gameClock);
    const saved = savedResult(clock, useStore(results));
    const inRoom = !!useStore(room);
    useStore(hider);
    if (!clock) return inRoom ? <Before /> : null;
    if (saved) return <Saved result={saved} />;
    return clock.foundAt === null ? (
        <Running clock={clock} />
    ) : (
        <Finish clock={clock} />
    );
};
