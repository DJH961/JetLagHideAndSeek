/** For hiders, whose tab bar has no stations: how they still get at them; within `Rows`. */
import { useStore } from "@nanostores/react";

import { showOtherStations } from "@/components/hider/stationsController";
import { SwitchRow } from "@/components/tabs/parts";
import { hiderStationsTab } from "@/lib/appearance";
import { hider } from "@/lib/hider";

export const HiderStations = () => {
    const hiding = useStore(hider).enabled;
    const on = useStore(showOtherStations);
    const tab = useStore(hiderStationsTab);
    if (!hiding) return null;
    return (
        <>
            <SwitchRow
                title="Stations tab while hiding"
                hint="Beside the Hideout tab. Only on this phone."
                checked={tab}
                onChange={hiderStationsTab.set}
            />
            <SwitchRow
                title="Show other stations on the map"
                checked={on}
                onChange={showOtherStations.set}
            />
        </>
    );
};
