/** The hider's own endgame, which only this phone knows about. */
import { useStore } from "@nanostores/react";

import { timeText } from "@/components/EndgameBanner";
import { Crosshair, Flag, ScanSearch } from "@/components/icons";
import { Row, Rows } from "@/components/tabs/parts";
import { Segmented } from "@/components/ui/segmented";
import { hidingRadiusUnits, questions } from "@/lib/context";
import { hider, runningEndgame } from "@/lib/hider";
import {
    basisSentence,
    endgameCanStop,
    type EndgameMode,
    endgameMode,
    setEndgameMode,
} from "@/lib/hiderController";
import { openPage } from "@/lib/panelPages";
import { percentText, zoneLeft } from "@/lib/searchStation";
import { clockTick, serverNow } from "@/lib/share/endgame";
import { LOCATION_FRESH_MS, players } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { zoneRadius } from "@/lib/zoneRadius";

import { spotIn, useMyZone, useZoneOnMap } from "./MyZone";
import { useSpotRow } from "./spotRow";

/** What the hider can expect from the endgame warning in a room. */
const roomText = (seekers: number, sharing: number) =>
    seekers === 0
        ? "No seekers in the room yet."
        : `${sharing} of ${seekers} ${seekers === 1 ? "seeker shares their location" : "seekers share their location"}${sharing === 0 ? ", so switch the endgame on yourself" : ""}.`;

const RoomNotes = () => {
    const everyone = useStore(players);
    useStore(clockTick);
    const seekers = everyone.filter((p) => p.role === "seeker" && !p.isMe);
    const now = serverNow();
    const sharing = seekers.filter(
        (p) => p.location && now - p.location.at < LOCATION_FRESH_MS,
    );
    return <p>{roomText(seekers.length, sharing.length)}</p>;
};

const zoneHint = (found: ReturnType<typeof useMyZone>["found"]) => {
    if (!found) return "What the answers leave of it";
    const cuts = found.rows.filter(
        (row) => zoneLeft(found, row.key).share < 0.995,
    ).length;
    if (!cuts) return "No answer cuts it yet";
    const inside = spotIn(found);
    return `${cuts} ${cuts === 1 ? "answer cuts" : "answers cut"} it. ${percentText(zoneLeft(found, null).share)} is left${inside === null ? "" : inside ? ", you are in it" : ", you are not in it"}`;
};

export const EndgamePage = () => {
    useZoneOnMap();
    const { found } = useMyZone();
    const state = useStore(hider);
    const list = useStore(questions);
    const radius = useStore(zoneRadius);
    const unit = useStore(hidingRadiusUnits);
    const inRoom = !!useStore(room);
    const spot = useSpotRow().text;

    const span = runningEndgame(state);
    const mode = endgameMode(state);
    return (
        <>
            <div className="-mt-2 flex flex-col">
                <Rows>
                    <Row
                        icon={ScanSearch}
                        strong
                        title="My zone"
                        hint={zoneHint(found)}
                        onClick={() => openPage("hider", "zone")}
                    />
                    <Row
                        icon={Crosshair}
                        strong
                        title="My spot"
                        hint={
                            state.spot ? `${spot}. Seekers do not see it` : spot
                        }
                        onClick={() => openPage("hider", "place")}
                    />
                    <Row
                        icon={Flag}
                        strong
                        title="Endgame"
                        hint={
                            <span role="status">
                                {span
                                    ? `${span.by === "hand" ? "By you" : "By itself"}, since ${timeText(span.from)}`
                                    : mode === "off"
                                      ? "Off until the seekers leave and come back"
                                      : "Not running"}
                            </span>
                        }
                        end={
                            <Segmented<EndgameMode>
                                label="Endgame"
                                value={mode}
                                options={[
                                    { value: "auto", label: "Auto" },
                                    { value: "on", label: "On" },
                                    {
                                        value: "off",
                                        label: "Off",
                                        disabled:
                                            mode !== "off" &&
                                            !endgameCanStop(state),
                                    },
                                ]}
                                onChange={setEndgameMode}
                            />
                        }
                    />
                </Rows>
            </div>
            <div className="flex flex-col gap-2 px-4 text-[13px] text-muted-foreground">
                <p className="text-foreground">
                    {basisSentence(list, state, radius, unit)}
                </p>
                <p>
                    Auto starts and stops as seekers with a shared location
                    enter and leave your zone. Switch it on yourself if you know
                    they are there.
                </p>
                {inRoom && <RoomNotes />}
            </div>
        </>
    );
};
