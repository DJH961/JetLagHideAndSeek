/** The Game tab: the round first, then all else as cells and tiles. */
import { useStore } from "@nanostores/react";
import { useEffect, useState } from "react";

import { CurseRow } from "@/components/curses/Curses";
import { useSetupPages } from "@/components/flow/SetupPage";
import { CheckAnswers } from "@/components/game/CheckAnswers";
import { EndPage, LeaveSheet } from "@/components/game/EndPage";
import { GamePanel } from "@/components/game/GamePanel";
import { NeedsYouList } from "@/components/game/NeedsYouList";
import { Results, useBestText } from "@/components/game/Results";
import { RoundNotes, useNotesText } from "@/components/game/RoundNotes";
import { primaryClass } from "@/components/hider/styles";
import {
    BookOpen,
    CircleAlert,
    CircleArrowUp,
    CircleDot,
    ClipboardCheck,
    ClipboardList,
    Flag,
    Layers,
    LogOut,
    RefreshCw,
    Share2,
    Timer,
    TrainFront,
    Trophy,
    Users,
} from "@/components/icons";
import { setNoGps } from "@/components/map/NoGps";
import { PicturePage, usePictureTitle } from "@/components/people/PicturePage";
import { openRulebook } from "@/components/rulebook/Rulebook";
import { NoGpsRow } from "@/components/settings/LocationRows";
import {
    Cell,
    CellTable,
    Facts,
    NeedsYou,
    Row,
    Rows,
    Tile,
    Tiles,
} from "@/components/tabs/parts";
import { TabPages } from "@/components/tabs/TabPages";
import { panel } from "@/lib/appearance";
import {
    hidingRadius,
    hidingRadiusUnits,
    questions,
    trainStations,
} from "@/lib/context";
import { type Distance } from "@/lib/edition";
import {
    checkable,
    checkRequest,
    checkResult,
    isPending,
} from "@/lib/game/check";
import { distanceText } from "@/lib/game/flow";
import {
    curses,
    gameClock,
    gameNow,
    gameOver,
    houseRules,
    replies,
    results,
    sizeNow,
} from "@/lib/game/ledger";
import { phaseOf } from "@/lib/game/model";
import { needsYou } from "@/lib/game/needsYou";
import { answerMinutes } from "@/lib/game/rules";
import { type GameParts, gameParts, steadyParts } from "@/lib/gameTab";
import { hider } from "@/lib/hider";
import { openPage, pageOf, panelPages } from "@/lib/panelPages";
import { updateLine } from "@/lib/share/appLevel";
import { comparedMap } from "@/lib/share/compareSession";
import { clockTick } from "@/lib/share/endgame";
import { players } from "@/lib/share/gameRoom";
import { room, roomStatus, syncNow } from "@/lib/share/roomSession";

import { MapSharing } from "./MapSharing";
import { PhoneTrouble, Players, usePlayersText } from "./Players";
import {
    HowToPlay,
    JoinRoom,
    PlayAlone,
    PlayTogether,
    StartRoom,
} from "./PlayPages";
import { ROOM_STATES } from "./roomStates";

/** Nothing while all is well. */
const Problems = () => {
    const state = useStore(roomStatus).state;
    const [leaving, setLeaving] = useState(false);
    const { icon: Icon, long } = ROOM_STATES[state];
    if (state === "gone" || leaving) {
        return (
            <>
                <NeedsYou
                    icon={CircleAlert}
                    title={ROOM_STATES.gone.long}
                    text="Leaving keeps the map"
                    action={
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={() => setLeaving(true)}
                        >
                            <LogOut aria-hidden className="size-4" />
                            Leave
                        </button>
                    }
                />
                {leaving && <LeaveSheet onClose={() => setLeaving(false)} />}
            </>
        );
    }
    if (state !== "offline") return null;
    return (
        <Rows>
            <Row
                icon={Icon}
                title="Offline"
                hint={long.replace("Offline: changes", "Changes")}
                end={
                    <button
                        type="button"
                        aria-label="Sync"
                        className="flex size-11 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => void syncNow()}
                    >
                        <RefreshCw aria-hidden className="size-5" />
                    </button>
                }
            />
        </Rows>
    );
};

/** Until the hiders are found: who misses part of the game. */
const OldApps = () => {
    useStore(clockTick);
    const now = gameNow();
    const line = updateLine(useStore(players), useStore(houseRules), now);
    const phase = phaseOf(useStore(gameClock), now);
    if (!line || phase === "found") return null;
    return (
        <NeedsYou
            icon={CircleArrowUp}
            title={line}
            text="Close it fully and open it again. Until then new questions can be missing."
        />
    );
};

/** The part of the rules which fits the moment. */
const useRules = () => {
    const clock = useStore(gameClock);
    useStore(clockTick);
    if (!clock) return "round";
    if (clock.foundAt !== null) return "results";
    return phaseOf(clock, gameNow()) === "hiding" ? "hiding" : "asking";
};

const useCheckText = () => {
    const count = checkable(useStore(questions), useStore(replies)).length;
    const pending = isPending(useStore(checkRequest), useStore(checkResult));
    const { enabled } = useStore(hider);
    if (pending && count && !enabled) return "Hiders are asked";
    return count
        ? `${count} ${count === 1 ? "answer" : "answers"}`
        : "No answers yet";
};

const useParts = () => {
    const { check, corrected } = useStore(needsYou);
    const open = useStore(panel);
    const page = pageOf("share", useStore(panelPages));
    const looking = open === "share" && !page;
    const now = gameParts({
        inRoom: !!useStore(room),
        clock: !!useStore(gameClock),
        hiding: useStore(hider).enabled,
        answers:
            checkable(useStore(questions), useStore(replies)).length +
            corrected +
            +check,
        results: useStore(results).length,
        notes: useNotesText() === "None" ? 0 : 1,
        // Or curses, which a new game clears as well
        questions: useStore(questions).length + useStore(curses).length,
        over: !!useStore(gameOver),
    });
    const [shown, setShown] = useState(now);
    const next = steadyParts(shown, now, looking);
    if (next !== shown) setShown(next);
    return next;
};

const Overview = ({ parts }: { parts: GameParts }) => {
    const inRoom = !!useStore(room);
    const { check, corrected, blocked } = useStore(needsYou);
    const stations = useStore(trainStations).length;
    const size = useStore(sizeNow);
    const radius = distanceText({
        value: useStore(hidingRadius),
        unit: useStore(hidingRadiusUnits) as Distance["unit"],
    });
    const minutes = answerMinutes("radius", size, useStore(houseRules));
    const people = usePlayersText();
    const answers = useCheckText();
    const best = useBestText();
    const notes = useNotesText();
    const go = (page: string) => () => openPage("share", page);
    const cells = [
        inRoom && {
            icon: Users,
            title: "Players",
            value: people,
            count: +blocked,
            page: "players",
        },
        parts.check && {
            icon: ClipboardCheck,
            title: "Check answers",
            value: answers,
            count: +(check || corrected > 0),
            page: "check",
        },
        parts.results && {
            icon: Trophy,
            title: "Leaderboard",
            value: best,
            page: "results",
        },
        parts.notes && {
            icon: Flag,
            title: "Round notes",
            value: notes,
            page: "notes",
        },
    ].filter((cell) => !!cell);
    if (!cells.length && !parts.setup) return null;
    return (
        <CellTable>
            {cells.map(({ page, ...cell }, i) => (
                <Cell
                    key={page}
                    {...cell}
                    // No half row is left empty
                    wide={cells.length % 2 > 0 && i === cells.length - 1}
                    onClick={go(page)}
                />
            ))}
            {parts.setup && (
                <Cell
                    wide
                    icon={ClipboardList}
                    title="Set-up and house rules"
                    onClick={go("setup")}
                >
                    <Facts
                        items={[
                            {
                                icon: Layers,
                                text: size[0].toUpperCase() + size.slice(1),
                            },
                            { icon: CircleDot, text: radius },
                            ...(stations
                                ? [{ icon: TrainFront, text: `${stations}` }]
                                : []),
                            { icon: Timer, text: `${minutes} min` },
                        ]}
                    />
                </Cell>
            )}
        </CellTable>
    );
};

const Main = () => {
    const inRoom = !!useStore(room);
    const parts = useParts();
    const [leaving, setLeaving] = useState(false);
    return (
        <>
            {inRoom && <Problems />}
            <NeedsYouList />
            {inRoom && <OldApps />}
            <CurseRow />
            <GamePanel />
            {parts.ask && <HowToPlay />}
            {/* High up: it is switched during a running game */}
            <Rows>
                <NoGpsRow title="No GPS" onChange={setNoGps} />
            </Rows>
            <Overview parts={parts} />
            {/* With large text the last row is filled as well */}
            <Tiles className="flex flex-wrap [&>*]:grow [&>*]:basis-[5em]">
                {parts.together && (
                    <Tile
                        icon={Users}
                        label="Play together"
                        onClick={() => openPage("share", "room")}
                    />
                )}
                <Tile
                    icon={BookOpen}
                    label="Rulebook"
                    onClick={() => openRulebook()}
                />
                <Tile
                    icon={Share2}
                    label="Share or save map"
                    onClick={() => openPage("share", "share")}
                />
                {(parts.end || parts.leave) && (
                    <Tile
                        icon={LogOut}
                        label={parts.end ? "End or leave" : "Leave the room"}
                        onClick={() =>
                            parts.end
                                ? openPage("share", "end")
                                : setLeaving(true)
                        }
                    />
                )}
            </Tiles>
            {leaving && <LeaveSheet onClose={() => setLeaving(false)} />}
        </>
    );
};

/** Gone once in a room. */
const WAYS = ["room", "start", "join", "alone"];

/** Right after starting a room, inviting is what there is to do. */
const useFirstPage = () => {
    const inRoom = !!useStore(room);
    const compared = !!useStore(comparedMap);
    useEffect(() => {
        const at = pageOf("share");
        if (at && !WAYS.includes(at)) return;
        const inviting =
            inRoom && !gameClock.get() && players.get().length <= 1;
        panelPages.set({
            ...panelPages.get(),
            share: compared ? ["share"] : inviting ? ["players"] : [],
        });
    }, [inRoom, compared]);
};

export const RoomSection = () => {
    const inRoom = !!useStore(room);
    const clock = useStore(gameClock);
    const rules = useRules();
    const setup = useSetupPages();
    const pictureTitle = usePictureTitle();
    useFirstPage();
    return (
        <TabPages
            panel="share"
            root={{ rules, content: <Main /> }}
            pages={{
                players: inRoom && {
                    title: "Players",
                    rules: "round",
                    content: <Players />,
                },
                picture: inRoom && {
                    title: pictureTitle,
                    content: <PicturePage />,
                },
                phone: inRoom && {
                    title: "Somebody’s phone does not work",
                    content: <PhoneTrouble />,
                },
                // Mounted from the start, so that a check is not lost
                check: {
                    title: "Check answers",
                    rules: "asking",
                    content: <CheckAnswers />,
                    keep: true,
                },
                results: {
                    title: "Leaderboard",
                    rules: "results",
                    content: <Results />,
                },
                notes: {
                    title: "Round notes",
                    rules: "deductions",
                    content: <RoundNotes />,
                },
                share: {
                    title: "Share or save map",
                    content: <MapSharing />,
                },
                end: { title: "End or leave", content: <EndPage /> },
                room: !inRoom &&
                    !!clock && {
                        title: "Play together",
                        rules: "round",
                        content: <PlayTogether />,
                    },
                start: !inRoom && {
                    title: "Start a room",
                    rules: "round",
                    content: <StartRoom />,
                },
                join: !inRoom && {
                    title: "Join a room",
                    content: <JoinRoom />,
                },
                alone: !inRoom &&
                    !clock && {
                        title: "Play on this phone",
                        rules: "round",
                        content: <PlayAlone />,
                    },
                ...setup,
            }}
        />
    );
};
