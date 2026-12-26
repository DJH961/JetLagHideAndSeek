import * as turf from "@turf/turf";

import { coveredHeight, TOP_INSET } from "@/components/map/view";
import { panel, panelSize } from "@/lib/appearance";
import { leafletMapContext } from "@/lib/context";
import type { DifferentPair } from "@/lib/share/compare";
import {
    compareEffects,
    showPair,
    zoneChecks,
} from "@/lib/share/compareSession";

/** Both pins and everything that changes, in the part of the map in view. */
export const showOnMap = (pair: DifferentPair) => {
    showPair(pair);
    panel.set("share");
    panelSize.set("half");
    const map = leafletMapContext.get();
    if (!map) return;
    const points = [pair.mine, pair.theirs].flatMap((question) => {
        const data = question.data as any;
        return question.id === "thermometer"
            ? [
                  [data.lngA, data.latA],
                  [data.lngB, data.latB],
              ]
            : [[data.lng, data.lat]];
    });
    const effect = compareEffects.get()[pair.mine.key];
    const areas =
        effect && effect !== "error" ? [effect.removed, effect.added] : [];
    const check = zoneChecks.get()[pair.mine.key]?.check;
    if (check?.status === "flip") {
        for (const { place } of [check.mine, check.theirs]) {
            if (place) points.push([place.lng, place.lat]);
        }
    }
    const [west, south, east, north] = turf.bbox(
        turf.featureCollection<any>([
            turf.multiPoint(points),
            ...areas.filter((area) => area !== null),
        ]),
    );
    map.fitBounds(
        [
            [south, west],
            [north, east],
        ],
        {
            paddingTopLeft: [32, TOP_INSET + 24],
            paddingBottomRight: [32, coveredHeight(map) + 24],
            maxZoom: 17,
        },
    );
};
