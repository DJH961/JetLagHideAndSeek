/** Which printed cards of a place belong to the game: those of Luxembourg. */
import * as turf from "@turf/turf";
import { computed } from "nanostores";

import { mapGeoJSON, mapGeoLocation, polyGeoJSON } from "@/lib/context";
import { inLuxembourg } from "@/maps/luxembourg";

import { type CurseCard, CURSES } from "./curses";
import { houseRules } from "./ledger";

/** Luxembourg City with its quarters: west, south, east, north. */
const CITY: [number, number, number, number] = [6.069, 49.56, 6.205, 49.656];
/** The city is 14 km across, its canton 25. */
const CITY_KM = 20;

/** Where the game is played, by the middle and the width of its area. */
export const playedIn = computed(
    [mapGeoJSON, polyGeoJSON, mapGeoLocation],
    (loaded, drawn, place): "city" | "country" | null => {
        const area = drawn ?? loaded;
        // Until the border is loaded: the place itself, which is lat first
        const extent = place.properties.extent as number[] | undefined;
        const [west, south, east, north] = area?.features.length
            ? turf.bbox(area)
            : extent?.length === 4
              ? [
                    Math.min(extent[1], extent[3]),
                    Math.min(extent[0], extent[2]),
                    Math.max(extent[1], extent[3]),
                    Math.max(extent[0], extent[2]),
                ]
              : [
                    place.geometry.coordinates[1],
                    place.geometry.coordinates[0],
                    place.geometry.coordinates[1],
                    place.geometry.coordinates[0],
                ];
        const lng = (west + east) / 2;
        const lat = (south + north) / 2;
        if (!inLuxembourg(lat, lng)) return null;
        const across = turf.distance([west, south], [east, north], {
            units: "kilometers",
        });
        const inCity =
            lng > CITY[0] && lng < CITY[2] && lat > CITY[1] && lat < CITY[3];
        return inCity && across <= CITY_KM ? "city" : "country";
    },
);

const belongs = (c: CurseCard, where: "city" | "country" | null) =>
    c.city ? where === "city" : where !== null;

/** The curses to choose from. One which was played is known everywhere. */
export const curseChoice = computed(
    [playedIn, houseRules],
    (where, { cardsOff = [], xCurses }) =>
        CURSES.filter((c) =>
            c.set === "luxembourg"
                ? belongs(c, where) && !cardsOff.includes(c.id)
                : c.set !== "expert" || xCurses,
        ),
);

/** The printed cards of the place played in, also those switched off. */
export const localCards = computed(playedIn, (where) =>
    CURSES.filter((c) => c.set === "luxembourg" && belongs(c, where)),
);
