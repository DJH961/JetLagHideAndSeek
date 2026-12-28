/** For hiders, whose tab bar has no stations: how they still get at them. */
import { useStore } from "@nanostores/react";

import { showOtherStations } from "@/components/hider/stationsController";
import { Switch } from "@/components/settingsParts";
import { hiderStationsTab } from "@/lib/appearance";
import { hider } from "@/lib/hider";

export const HiderStations = () => {
    const hiding = useStore(hider).enabled;
    const on = useStore(showOtherStations);
    const tab = useStore(hiderStationsTab);
    if (!hiding) return null;
    return (
        <>
            <Switch
                label="Stations tab while hiding"
                hint="Beside the Hider tab. Only on this phone."
                checked={tab}
                onChange={hiderStationsTab.set}
            />
            <Switch
                label="Show other stations on the map"
                checked={on}
                onChange={showOtherStations.set}
            />
        </>
    );
};
