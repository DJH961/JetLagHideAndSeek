/** For hiders, whose tab bar has no stations: whether the map shows them. */
import { useStore } from "@nanostores/react";

import { showOtherStations } from "@/components/hider/stationsController";
import { Switch } from "@/components/settingsParts";
import { hider } from "@/lib/hider";

export const HiderStations = () => {
    const hiding = useStore(hider).enabled;
    const on = useStore(showOtherStations);
    if (!hiding) return null;
    return (
        <Switch
            label="Show other stations on the map"
            checked={on}
            onChange={showOtherStations.set}
        />
    );
};
