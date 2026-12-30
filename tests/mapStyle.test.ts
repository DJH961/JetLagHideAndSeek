import { beforeEach, describe, expect, it } from "vitest";

import { baseTileLayer } from "@/lib/context";
import {
    chooseMapStyle,
    onSatellite,
    styleBefore,
    toggleSatellite,
} from "@/lib/mapStyle";

describe("the satellite button", () => {
    beforeEach(() => {
        styleBefore.set("transport");
        baseTileLayer.set("transport");
    });

    it("goes to the satellite map and back to the style before", () => {
        chooseMapStyle("neighbourhood");
        toggleSatellite();
        expect(baseTileLayer.get()).toBe("satellite");
        expect(onSatellite.get()).toBe(true);
        toggleSatellite();
        expect(baseTileLayer.get()).toBe("neighbourhood");
        expect(onSatellite.get()).toBe(false);
    });

    it("also goes back when satellite was chosen in the settings", () => {
        chooseMapStyle("osmcarto");
        chooseMapStyle("satellite");
        // A second tap on it forgets nothing
        chooseMapStyle("satellite");
        toggleSatellite();
        expect(baseTileLayer.get()).toBe("osmcarto");
    });

    it("never gets stuck on satellite", () => {
        baseTileLayer.set("satellite");
        styleBefore.set("satellite");
        toggleSatellite();
        expect(baseTileLayer.get()).toBe("transport");
    });
});
