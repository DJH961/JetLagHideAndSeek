/** Everything about where this phone is, for both roles; within `Rows`. */
import { useStore } from "@nanostores/react";
import { useEffect, useState } from "react";

import { HELD } from "@/components/hider/spotRow";
import {
    Crosshair,
    LocateFixed,
    LocateOff,
    MapPin,
    Radio,
} from "@/components/icons";
import { setNoGps } from "@/components/map/NoGps";
import { Row, SwitchRow } from "@/components/tabs/parts";
import { followMe } from "@/lib/context";
import { gpsPermission, handPlace, noGps } from "@/lib/gps";
import { hider } from "@/lib/hider";
import {
    followAgain,
    followGps,
    gpsError,
    spotMode,
    stopFollowing,
} from "@/lib/hiderController";
import { placeMe } from "@/lib/placeMe";
import { locationState, shareLocation } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { turnOnLocation } from "@/lib/share/seekerLocation";

const BLOCKED =
    "Location is blocked. Tap the icon beside the address, allow Location, then turn it on again.";

/** Whether the browser refuses this site the location. */
const useLocationBlocked = () => {
    const [blocked, setBlocked] = useState(false);
    useEffect(() => {
        let status: PermissionStatus | undefined;
        let gone = false;
        const read = () => setBlocked(status?.state === "denied");
        void gpsPermission().then((result) => {
            if (gone || !result) return;
            status = result;
            status.addEventListener("change", read);
            read();
        });
        return () => {
            gone = true;
            status?.removeEventListener("change", read);
        };
    }, []);
    return blocked;
};

/** Where a seeker is, chosen on the map. */
const PlaceRow = () => (
    <Row
        icon={MapPin}
        title={useStore(handPlace) ? "Move my place" : "Set my place"}
        hint="It counts wherever GPS would"
        onClick={placeMe}
    />
);

/** The one switch, outside of the location rows. */
export const NoGpsRow = ({
    title = "Play without GPS",
    onChange = noGps.set,
}: {
    title?: string;
    onChange?: (on: boolean) => void;
}) => (
    <SwitchRow
        icon={LocateOff}
        title={title}
        hint="You place yourself on the map"
        checked={useStore(noGps)}
        onChange={onChange}
    />
);

export const LocationRows = () => {
    const $room = useStore(room);
    const $hider = useStore(hider);
    const hiding = $hider.enabled;
    const $followMe = useStore(followMe);
    const $share = useStore(shareLocation);
    const { state } = useStore(locationState);
    const follow = useStore(followGps);
    const mode = useStore(spotMode);
    const problem = useStore(gpsError);
    const blocked = useLocationBlocked();
    const without = useStore(noGps);
    const sharing = $share && state !== "off";
    const shareHint = !sharing
        ? "Off. Teammates cannot see you, and hiders get no endgame warning."
        : {
              waiting: without
                  ? "Set your place on the map first"
                  : "Finding your location",
              sharing:
                  "Teammates see you on their map. Hiders need it for the endgame warning.",
              blocked: "Blocked by the browser",
              failed: "No GPS signal",
          }[state as "waiting" | "sharing" | "blocked" | "failed"];
    const trouble =
        blocked || state === "blocked" ? BLOCKED : hiding ? problem : null;

    const share = (
        <SwitchRow
            icon={Radio}
            title="Share with the room"
            hint={shareHint}
            checked={sharing}
            onChange={(on) =>
                on ? turnOnLocation() : shareLocation.set(false)
            }
        />
    );
    const own = (
        <SwitchRow
            icon={LocateOff}
            title="Play without GPS"
            hint="You place yourself on the map"
            checked={without}
            onChange={setNoGps}
        />
    );
    if (without) {
        return (
            <>
                {own}
                {!hiding && <PlaceRow />}
                {!hiding && $room && share}
            </>
        );
    }

    return (
        <>
            <SwitchRow
                icon={Crosshair}
                title="Show me on the map"
                hint={
                    hiding &&
                    "Only here. While you hide, your location is never sent to anyone."
                }
                checked={$followMe}
                onChange={followMe.set}
            />
            {hiding ? (
                <SwitchRow
                    icon={LocateFixed}
                    title="Keep my spot up to date"
                    hint={
                        mode === "endgame"
                            ? "Again once the endgame is over"
                            : mode === "follows" || mode === "off"
                              ? "With GPS, while the app is open"
                              : `Not now. ${HELD[mode].text}`
                    }
                    checked={
                        follow && (mode === "follows" || mode === "endgame")
                    }
                    onChange={(on) => {
                        gpsError.set(null);
                        if (on) followAgain();
                        else stopFollowing();
                    }}
                />
            ) : (
                $room && share
            )}
            {own}
            {trouble && (
                <p
                    role="status"
                    className="px-4 py-2 text-[13px] text-destructive"
                >
                    {trouble}
                </p>
            )}
        </>
    );
};
