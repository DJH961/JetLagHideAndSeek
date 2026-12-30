/** Everything about where this phone is, for both roles; within `Rows`. */
import { useStore } from "@nanostores/react";
import { Crosshair, LocateFixed, Radio } from "lucide-react";
import { useEffect, useState } from "react";

import { HELD } from "@/components/hider/spotRow";
import { SwitchRow } from "@/components/tabs/parts";
import { followMe } from "@/lib/context";
import { hider } from "@/lib/hider";
import {
    followAgain,
    followGps,
    gpsError,
    spotMode,
    stopFollowing,
} from "@/lib/hiderController";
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
        navigator.permissions
            ?.query({ name: "geolocation" })
            .then((result) => {
                if (gone) return;
                status = result;
                status.addEventListener("change", read);
                read();
            })
            .catch(() => {});
        return () => {
            gone = true;
            status?.removeEventListener("change", read);
        };
    }, []);
    return blocked;
};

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
    const sharing = $share && state !== "off";
    const shareHint = !sharing
        ? "Off. Teammates cannot see you, and hiders get no endgame warning."
        : {
              waiting: "Finding your location",
              sharing:
                  "Teammates see you on their map. Hiders need it for the endgame warning.",
              blocked: "Blocked by the browser",
              failed: "No GPS signal",
          }[state as "waiting" | "sharing" | "blocked" | "failed"];
    const trouble =
        blocked || state === "blocked" ? BLOCKED : hiding ? problem : null;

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
                $room && (
                    <SwitchRow
                        icon={Radio}
                        title="Share with the room"
                        hint={shareHint}
                        checked={sharing}
                        onChange={(on) =>
                            on ? turnOnLocation() : shareLocation.set(false)
                        }
                    />
                )
            )}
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
