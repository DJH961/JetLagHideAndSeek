/** The ways into the endgame map outside the list of stations. */
import { useStore } from "@nanostores/react";

import { actionClass } from "@/components/hider/styles";
import { hidingRadius, hidingRadiusUnits, questions } from "@/lib/context";
import { hider } from "@/lib/hider";
import {
    isHiderEndgame,
    showMyZone,
    startSearch,
    startStationSearch,
    stationSearch,
} from "@/lib/searchStation";
import { endgame } from "@/lib/share/endgame";
import { sharedZones, shareZone } from "@/lib/share/roomSession";

import { SearchView } from "./SearchView";

// Also needed where the Stations panel was never opened
startStationSearch();

const rowClass = "flex flex-wrap items-center justify-between gap-2";

/** One slim line about what one side shared, with its buttons. */
function Shared({
    mine,
    others,
}: {
    /** My side has shared its map. */
    mine: boolean;
    others: string;
}) {
    if (!mine) return null;
    return (
        <div className={rowClass}>
            <p className="text-[13px]">Your map is shared with the {others}.</p>
            <button
                type="button"
                className={actionClass}
                onClick={() => shareZone(null)}
            >
                Stop sharing
            </button>
        </div>
    );
}

/** For hiders: the same view of their own zone, once it is endgame. */
export function ShowMyZone() {
    const search = useStore(stationSearch);
    const state = useStore(hider);
    const list = useStore(questions);
    const radius = useStore(hidingRadius);
    const unit = useStore(hidingRadiusUnits);
    const seekers = useStore(endgame);
    const shared = useStore(sharedZones);

    if (!state.enabled) return null;
    if (search?.hider) return <SearchView />;

    const offered =
        !!state.station &&
        (!!shared.seeker ||
            !!shared.hider ||
            isHiderEndgame(state, list, radius, unit, seekers.length));
    if (!offered && !shared.seeker && !shared.hider) return null;

    return (
        <div className="flex flex-col gap-1">
            <div className={rowClass}>
                <p className="text-[13px]" role="status">
                    {shared.seeker
                        ? "The seekers shared their map."
                        : "Endgame: see your zone."}
                    {!state.station && " Choose your station to compare."}
                </p>
                {offered && (
                    <button
                        type="button"
                        className={actionClass}
                        onClick={showMyZone}
                    >
                        Show my zone
                    </button>
                )}
            </div>
            <Shared mine={!!shared.hider} others="seekers" />
        </div>
    );
}

/** For seekers: what was shared, while no station is searched. */
export function SeekerShared() {
    const state = useStore(hider);
    const shared = useStore(sharedZones);
    if (state.enabled || (!shared.hider && !shared.seeker)) return null;

    return (
        <div className="flex flex-col gap-1">
            {shared.hider && (
                <div className={rowClass}>
                    <p className="text-[13px]" role="status">
                        The hiders shared their map.
                    </p>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => startSearch(shared.hider!.station.id)}
                    >
                        Compare
                    </button>
                </div>
            )}
            <Shared mine={!!shared.seeker} others="hiders" />
        </div>
    );
}
