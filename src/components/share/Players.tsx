import { useStore } from "@nanostores/react";
import { MapPin, MapPinOff, TriangleAlert } from "lucide-react";

import { boxClass } from "@/components/hider/styles";
import { Button } from "@/components/ui/button";
import {
    LOCATION_FRESH_MS,
    locationState,
    type Player,
    players,
    shareLocation,
} from "@/lib/share/gameRoom";
import { createRoomLink } from "@/lib/share/links";
import { room } from "@/lib/share/roomSession";
import { turnOnLocation } from "@/lib/share/seekerLocation";
import { splitOff, splitText } from "@/lib/team";

import { Disclosure } from "./Disclosure";
import { Note, Rows } from "./parts";
import { LinkResult } from "./ShareMyMap";

const ago = (time: number, now: number) => {
    const minutes = Math.floor((now - time) / 60_000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes} min ago`;
    return `${Math.floor(minutes / 60)} h ago`;
};

const MY_LOCATION = {
    off: "Off",
    waiting: "Waiting for GPS",
    sharing: "Sharing",
    blocked: "Blocked",
    failed: "No GPS",
};

/** Older than this, a phone's last sign of life is worth saying. */
const QUIET_MS = 2 * 60_000;

const Who = ({ player, now }: { player: Player; now: number }) => (
    <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-1.5">
            <span className="truncate text-[15px]">
                {player.name || "Unnamed"}
                {player.isMe && " (you)"}
            </span>
        </span>
        {!player.isMe && now - player.seenAt >= QUIET_MS && (
            <span className="block text-[13px] tabular-nums text-muted-foreground">
                seen {ago(player.seenAt, now)}
            </span>
        )}
    </span>
);

/** My own row as a seeker: what my location does, and its switch. */
const MyRow = ({ player, now }: { player: Player; now: number }) => {
    const $share = useStore(shareLocation);
    const { state } = useStore(locationState);
    const off = !$share || state === "off";
    const shown = off ? "off" : state;
    const Icon = off
        ? MapPinOff
        : state === "blocked" || state === "failed"
          ? TriangleAlert
          : MapPin;
    return (
        <li>
            <label className="flex min-h-11 cursor-pointer items-center gap-2">
                <Who player={player} now={now} />
                <span className="flex shrink-0 items-center gap-1 text-[13px]">
                    <Icon aria-hidden className="size-3.5 shrink-0" />
                    <span role="status">{MY_LOCATION[shown]}</span>
                </span>
                <input
                    type="checkbox"
                    role="switch"
                    aria-label="Share my location"
                    className={boxClass}
                    checked={!off}
                    onChange={(e) =>
                        e.target.checked
                            ? turnOnLocation()
                            : shareLocation.set(false)
                    }
                />
            </label>
            {off && <Note>Hiders get no endgame warning while it is off.</Note>}
            {shown === "blocked" && (
                <div className="flex items-center gap-2 pb-1">
                    <Note>
                        Tap the icon beside the address, allow Location, then
                        tap Turn on.
                    </Note>
                    <Button
                        type="button"
                        className="h-11 shrink-0"
                        onClick={turnOnLocation}
                    >
                        <MapPin aria-hidden />
                        Turn on
                    </Button>
                </div>
            )}
        </li>
    );
};

const PlayerRow = ({ player, now }: { player: Player; now: number }) => {
    if (player.isMe && player.role === "seeker") {
        return <MyRow player={player} now={now} />;
    }
    const { location } = player;
    const seeker = player.role === "seeker";
    const age = seeker && location ? now - location.at : 0;
    const fresh = seeker && location && age < LOCATION_FRESH_MS;
    const Icon = seeker && location ? MapPin : MapPinOff;
    return (
        <li className="flex min-h-10 items-center gap-2 py-0.5">
            <Who player={player} now={now} />
            <span
                className={`flex shrink-0 items-center gap-1 text-[13px] tabular-nums ${fresh ? "text-foreground" : "text-muted-foreground"}`}
            >
                <Icon aria-hidden className="size-3.5 shrink-0" />
                {!seeker
                    ? "Not shared"
                    : !location
                      ? "No location"
                      : age < 60_000
                        ? "Live"
                        : `${Math.floor(age / 60_000)} min old`}
            </span>
        </li>
    );
};

/** Both teams, and the invitation, which is open while I'm alone. */
export const Players = ({ now, gone }: { now: number; gone: boolean }) => {
    const $room = useStore(room)!;
    const $players = useStore(players);
    const teams = [
        ["Seekers", $players.filter((p) => p.role !== "hider")],
        ["Hiders", $players.filter((p) => p.role === "hider")],
    ] as const;
    const apart = splitOff($players, now);
    return (
        <div className="flex flex-col">
            {teams.map(
                ([title, list]) =>
                    list.length > 0 && (
                        <section key={title}>
                            <h4 className="pt-2 text-[13px] font-semibold text-muted-foreground">
                                {title}, {list.length}
                            </h4>
                            {title === "Seekers" && apart && (
                                <p className="flex gap-2 text-[13px]">
                                    <TriangleAlert
                                        aria-hidden
                                        className="size-4 shrink-0 text-destructive"
                                    />
                                    Split up: {splitText(apart)}
                                </p>
                            )}
                            <Rows>
                                {list.map((p) => (
                                    <PlayerRow
                                        key={p.clientId}
                                        player={p}
                                        now={now}
                                    />
                                ))}
                            </Rows>
                        </section>
                    ),
            )}
            {!gone && (
                <Disclosure
                    label="Invite players"
                    className="border-t border-border font-semibold"
                    defaultOpen={$players.length <= 1}
                >
                    <LinkResult url={createRoomLink($room.id, $room.key)} />
                </Disclosure>
            )}
        </div>
    );
};
