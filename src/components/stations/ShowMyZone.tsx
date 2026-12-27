/** The hider's way to their own zone, outside the list of stations. */
import { useStore } from "@nanostores/react";

import { actionClass } from "@/components/hider/styles";
import {
    hidingRadiusUnits,
    questions,
} from "@/lib/context";
import { hider } from "@/lib/hider";
import {
    isHiderEndgame,
    showMyZone,
    startStationSearch,
    stationSearch,
} from "@/lib/searchStation";
import { endgame } from "@/lib/share/endgame";
import { zoneRadius } from "@/lib/zoneRadius";

import { SearchView } from "./SearchView";

// Also needed where the Stations panel was never opened
startStationSearch();

/** For hiders: the same view of their own zone, once it is endgame. */
export function ShowMyZone() {
    const search = useStore(stationSearch);
    const state = useStore(hider);
    const list = useStore(questions);
    const radius = useStore(zoneRadius);
    const unit = useStore(hidingRadiusUnits);
    const seekers = useStore(endgame);

    if (!state.enabled) return null;
    if (search?.hider) return <SearchView />;
    if (
        !state.station ||
        !isHiderEndgame(state, list, radius, unit, seekers.length)
    ) {
        return null;
    }

    return (
        <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px]" role="status">
                Endgame: see your zone.
            </p>
            <button type="button" className={actionClass} onClick={showMyZone}>
                Show my zone
            </button>
        </div>
    );
}
