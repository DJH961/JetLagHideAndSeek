/** The page "Players": who is on which side, how others get in, my location. */
import { useStore } from "@nanostores/react";
import { Fragment, type ReactNode, useEffect, useState } from "react";

import { actionClass, primaryClass } from "@/components/hider/styles";
import {
    CircleArrowUp,
    HiderIcon,
    MapPin,
    SeekerIcon,
    Share2,
    Smartphone,
    TriangleAlert,
    User,
    Users,
} from "@/components/icons";
import { PictureButton } from "@/components/people/PicturePage";
import { Portrait } from "@/components/people/Portrait";
import { RoleDialog } from "@/components/RoleDialog";
import { Heading, Pair, Row, Rows, SwitchRow } from "@/components/tabs/parts";
import { raiseFlag } from "@/lib/game/flags";
import { gameNow, requests, solo, writeRecords } from "@/lib/game/ledger";
import { agreeRequest } from "@/lib/game/requests";
import { noGps } from "@/lib/gps";
import { hider } from "@/lib/hider";
import { openPage } from "@/lib/panelPages";
import { looks } from "@/lib/portraits";
import { olderPlayers } from "@/lib/share/appLevel";
import { continueAlone } from "@/lib/share/continueAlone";
import { clockTick } from "@/lib/share/endgame";
import {
    LOCATION_FRESH_MS,
    locationState,
    type Player,
    players,
    shareLocation,
} from "@/lib/share/gameRoom";
import { createRoomLink } from "@/lib/share/links";
import { room, roomStatus } from "@/lib/share/roomSession";
import { turnOnLocation } from "@/lib/share/seekerLocation";
import { splitOff, splitText } from "@/lib/team";

import { Note, Sheet } from "./parts";
import { LinkResult } from "./ShareMyMap";

const ago = (time: number, now: number) => {
    const minutes = Math.floor((now - time) / 60_000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes} min ago`;
    return `${Math.floor(minutes / 60)} h ago`;
};

const MY_LOCATION = {
    off: "location off",
    waiting: "waiting for GPS",
    sharing: "shares location",
    blocked: "location blocked",
    failed: "no GPS",
};

/** Fair for all: their place is one they chose. */
const NO_GPS = "plays without GPS";

/** Older than this, a phone's last sign of life is worth saying. */
const QUIET_MS = 2 * 60_000;

/** The server's time, as far as this phone knows it. */
const useServerNow = () => {
    const offset = useStore(room)?.state.clockOffset ?? 0;
    const lastSyncAt = useStore(roomStatus).lastSyncAt ?? 0;
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 15_000);
        return () => clearInterval(timer);
    }, []);
    return Math.max(now, lastSyncAt) + offset;
};

/** "3, all live" for the cell which opens the page. */
export const usePlayersText = () => {
    useStore(clockTick);
    const all = useStore(players);
    const sharing = useStore(shareLocation);
    const mine = useStore(locationState).state;
    const now = gameNow();
    if (all.length <= 1) return "Only you";
    if (splitOff(all, now)) return `${all.length}, split up`;
    const seekers = all.filter((p) => p.role !== "hider");
    const quiet = seekers.filter((p) =>
        p.isMe
            ? !sharing || mine !== "sharing"
            : !p.location || now - p.location.at >= LOCATION_FRESH_MS,
    ).length;
    if (!seekers.length) return `${all.length}`;
    return quiet
        ? `${all.length}, ${quiet} without location`
        : `${all.length}, all live`;
};

const nameOf = (player: Player) =>
    `${player.name || "Unnamed"}${player.isMe ? " (you)" : ""}`;

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

const Face = ({ name }: { name: string }) => (
    <Portrait name={name || "?"} className="my-0.5 size-12 rounded-[5px]" />
);

/** My own row as a seeker: what my location does, and its switch. */
const MyRow = ({ player }: { player: Player }) => {
    const $share = useStore(shareLocation);
    const { state } = useStore(locationState);
    const off = !$share || state === "off";
    const shown = off ? "off" : state;
    const without = useStore(noGps);
    return (
        <div>
            <Row
                lead={<Face name={player.name} />}
                title={nameOf(player)}
                hint="Seeker"
                end={<PictureButton name={player.name} isMe />}
            />
            <SwitchRow
                icon={MapPin}
                title="My location"
                hint={
                    <span role="status">
                        {capital(
                            without && shown === "waiting"
                                ? "not on the map yet"
                                : MY_LOCATION[shown],
                        )}
                        {without && `, ${NO_GPS}`}
                    </span>
                }
                checked={!off}
                onChange={(on) =>
                    on ? turnOnLocation() : shareLocation.set(false)
                }
            />
            {off && (
                <div className="px-4 pb-2">
                    <Note>
                        Hiders get no endgame warning while your location is
                        off.
                    </Note>
                </div>
            )}
            {shown === "blocked" && (
                <div className="flex items-center gap-2 px-4 pb-2">
                    <div className="min-w-0 flex-1">
                        <Note>
                            Tap the icon beside the address, allow Location,
                            then tap Turn on.
                        </Note>
                    </div>
                    <button
                        type="button"
                        className={primaryClass}
                        onClick={turnOnLocation}
                    >
                        <MapPin aria-hidden className="size-4" />
                        Turn on
                    </button>
                </div>
            )}
        </div>
    );
};

const PlayerRow = ({ player, now }: { player: Player; now: number }) => {
    if (player.isMe && player.role !== "hider") {
        return <MyRow player={player} />;
    }
    const { location } = player;
    const seeker = player.role !== "hider";
    const age = location ? now - location.at : Infinity;
    return (
        <Row
            lead={<Face name={player.name} />}
            title={nameOf(player)}
            hint={[
                seeker
                    ? `Seeker, ${
                          !location
                              ? "no location"
                              : age < 60_000
                                ? "live"
                                : `${Math.floor(age / 60_000)} min old`
                      }`
                    : "Hider, never shared",
                player.noGps && NO_GPS,
                !player.isMe &&
                    now - player.seenAt >= QUIET_MS &&
                    `seen ${ago(player.seenAt, now)}`,
            ]
                .filter(Boolean)
                .join(", ")}
            end={<PictureButton name={player.name} isMe={player.isMe} />}
        />
    );
};

/** From so many on, each side has its own heading. */
const MANY = 5;

export const Players = () => {
    const now = useServerNow();
    const session = useStore(room);
    const gone = useStore(roomStatus).state === "gone";
    const all = useStore(players);
    const hiding = useStore(hider).enabled;
    // Open while alone, as there is nothing else to do
    const [chosen, setInviting] = useState<boolean | null>(null);
    const [changing, setChanging] = useState(false);
    const inviting = !gone && (chosen ?? all.length <= 1);
    const apart = splitOff(all, now);
    const older = olderPlayers(all, now);
    const away = Object.keys(useStore(looks)).filter(
        (name) => !all.some((p) => p.name === name),
    );
    // Myself first, so that my switch is at hand
    const sorted = [...all].sort((a, b) => +!!b.isMe - +!!a.isMe);
    const seekers = sorted.filter((p) => p.role !== "hider");
    const hiders = sorted.filter((p) => p.role === "hider");
    const rows = (list: Player[]) =>
        list.map((p) => (
            <div key={p.clientId}>
                <PlayerRow player={p} now={now} />
                {older.includes(p) && (
                    <p className="flex items-start gap-2 px-4 pb-2 text-[13px]">
                        <CircleArrowUp
                            aria-hidden
                            className="mt-0.5 size-4 shrink-0"
                        />
                        {p.isMe ? "You need" : "Needs"} to update the app: close
                        it fully and open it again
                    </p>
                )}
            </div>
        ));
    if (!session) return null;
    return (
        <>
            <Pair className="mx-2">
                {!gone && (
                    <button
                        type="button"
                        className={primaryClass}
                        aria-expanded={inviting}
                        onClick={() => setInviting(!inviting)}
                    >
                        <Share2 aria-hidden className="size-4 shrink-0" />
                        Invite
                    </button>
                )}
                <button
                    type="button"
                    aria-haspopup="dialog"
                    className={actionClass}
                    onClick={() => setChanging(true)}
                >
                    {hiding ? (
                        <SeekerIcon aria-hidden className="size-4 shrink-0" />
                    ) : (
                        <HiderIcon aria-hidden className="size-4 shrink-0" />
                    )}
                    Change role
                </button>
            </Pair>
            {inviting && (
                <div className="mx-2 rounded-md border bg-card p-1.5">
                    <LinkResult url={createRoomLink(session.id, session.key)} />
                </div>
            )}
            {apart && (
                <Rows>
                    <Row
                        icon={TriangleAlert}
                        strong
                        title="Seekers are split up"
                        hint={splitText(apart)}
                    />
                </Rows>
            )}
            {all.length < MANY ? (
                <Rows label="Players">{rows([...seekers, ...hiders])}</Rows>
            ) : (
                [
                    ["Seekers", seekers] as const,
                    ["Hiders", hiders] as const,
                ].map(
                    ([title, list]) =>
                        list.length > 0 && (
                            <Fragment key={title}>
                                <Heading>
                                    {title}, {list.length}
                                </Heading>
                                <Rows label={title}>{rows(list)}</Rows>
                            </Fragment>
                        ),
                )
            )}
            {away.length > 0 && (
                <>
                    <Heading>Not here now</Heading>
                    <Rows label="Not here now">
                        {away.map((name) => (
                            <Row
                                key={name}
                                lead={<Face name={name} />}
                                title={name}
                                end={<PictureButton name={name} />}
                            />
                        ))}
                    </Rows>
                </>
            )}
            <Rows>
                <Row
                    icon={Smartphone}
                    title="Somebody’s phone does not work"
                    onClick={() => openPage("share", "phone")}
                />
            </Rows>
            <RoleDialog open={changing} onOpenChange={setChanging} />
        </>
    );
};

const Ask = ({
    title,
    text,
    yes,
    onYes,
    onClose,
}: {
    title: string;
    text: ReactNode;
    yes: string;
    onYes: () => void;
    onClose: () => void;
}) => (
    <Sheet label={title} onDismiss={onClose}>
        <h2 className="text-[17px] font-semibold">{title}</h2>
        <p className="text-[15px]">{text}</p>
        <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
            <button type="button" className={actionClass} onClick={onClose}>
                Cancel
            </button>
            <button type="button" className={primaryClass} onClick={onYes}>
                {yes}
            </button>
        </div>
    </Sheet>
);

/** For when one side's phones fail: play on without them, or without a room. */
export const PhoneTrouble = () => {
    const gone = useStore(roomStatus).state === "gone";
    const side = useStore(hider).enabled ? "hiders" : "seekers";
    const others = side === "hiders" ? "seekers" : "hiders";
    const absent = useStore(solo)?.absent === others;
    const [asking, setAsking] = useState<"without" | "alone" | null>(null);
    const close = () => setAsking(null);
    const playWithout = () => {
        writeRecords(
            {
                "q:solo": {
                    absent: others,
                    by: room.get()?.name ?? "",
                    at: Math.round(gameNow()),
                },
            },
            { soon: true },
        );
        raiseFlag("solo", {
            title: `Playing on without the ${others}`,
            detail: "Requests count as agreed",
        });
        // What waits for them counts as agreed now
        for (const r of requests.get()) {
            if (r.state === "open" && r.by === side) agreeRequest(r.id);
        }
        close();
    };
    return (
        <>
            <Rows>
                {!gone && (
                    <Row
                        icon={Users}
                        title={`${others === "hiders" ? "Hiders" : "Seekers"} can’t use the app`}
                        hint={
                            absent
                                ? "You are playing without them"
                                : "Play on, and enter things for them"
                        }
                        disabled={absent}
                        onClick={() => setAsking("without")}
                    />
                )}
                <Row
                    icon={User}
                    title="Continue on my own"
                    hint="The game stays on this phone, without the room"
                    onClick={() => setAsking("alone")}
                />
            </Rows>
            {asking === "without" && (
                <Ask
                    title={`Play without the ${others}?`}
                    text={`Requests then count as agreed, and you enter ${others === "hiders" ? "answers" : "questions"} for them.`}
                    yes="Play without them"
                    onYes={playWithout}
                    onClose={close}
                />
            )}
            {asking === "alone" && (
                <Ask
                    title="Continue on your own?"
                    text="You leave the room, and the game stays on this phone."
                    yes="Continue alone"
                    onYes={() => {
                        close();
                        continueAlone();
                    }}
                    onClose={close}
                />
            )}
        </>
    );
};
