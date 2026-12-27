/** Which printed cards of a place belong to the game: those of Luxembourg. */
import * as turf from "@turf/turf";
import { computed } from "nanostores";

import { mapGeoJSON, mapGeoLocation, polyGeoJSON } from "@/lib/context";
import { inLuxembourg } from "@/maps/luxembourg";

import { CURSES } from "./curses";

/** Whether the middle of the game area is in the country of Luxembourg. */
export const playedInLuxembourg = computed(
    [mapGeoJSON, polyGeoJSON, mapGeoLocation],
    (loaded, drawn, place) => {
        const area = drawn ?? loaded;
        // Until the border is loaded, the place itself, which is lat first
        const [lng, lat] = area?.features.length
            ? turf.center(area).geometry.coordinates
            : [place.geometry.coordinates[1], place.geometry.coordinates[0]];
        return inLuxembourg(lat, lng);
    },
);

/** The curses to choose from. One which was played is known everywhere. */
export const curseChoice = computed(playedInLuxembourg, (here) =>
    CURSES.filter((c) => c.set !== "luxembourg" || here),
);
