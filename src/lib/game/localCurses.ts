/** Where the game is played, and which regional curses it has there. */
import * as turf from "@turf/turf";
import { computed } from "nanostores";

import { AREA_PACKS, type AreaPack, inPack, readyPackOf } from "@/lib/areas";
import { mapGeoJSON, mapGeoLocation, polyGeoJSON } from "@/lib/context";

import { areaCards } from "./areaCards";
import { CURSES } from "./curses";
import { houseRules } from "./ledger";
import { homes } from "./regionalGame";

/**
 * The packs, and the parts of them, which the game is played in, by the middle
 * and the width of its area: "luxembourg luxembourg/city". One text, so that
 * nothing is drawn again while it stays the same.
 */
const playedIn = computed(
    [mapGeoJSON, polyGeoJSON, mapGeoLocation],
    (loaded, drawn, place): string => {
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
        const across = turf.distance([west, south], [east, north], {
            units: "kilometers",
        });
        const ready = readyPackOf(drawn);
        return AREA_PACKS.filter((x) => x === ready || inPack(x, lat, lng))
            .flatMap((pack) => [
                pack.id,
                ...Object.entries(pack.cardRegions ?? {})
                    .filter(
                        ([, { bbox, maxKm }]) =>
                            lng > bbox[0] &&
                            lng < bbox[2] &&
                            lat > bbox[1] &&
                            lat < bbox[3] &&
                            across <= maxKm,
                    )
                    .map(([region]) => `${pack.id}/${region}`),
            ])
            .join(" ");
    },
);

const holds = (where: string, key: string) => where.split(" ").includes(key);

/** The packs the game is played in. */
export const packsHere = computed(playedIn, (where): AreaPack[] =>
    AREA_PACKS.filter((x) => holds(where, x.id)),
);

/** The packs whose curses belong to the game, with the parts it is played in. */
const regions = computed([playedIn, homes], (where, all): string => {
    const here = AREA_PACKS.filter((x) => x.cards && holds(all, x.id));
    return [
        ...here.map((x) => x.id),
        ...where
            .split(" ")
            .filter((x) => here.some((pack) => x.startsWith(`${pack.id}/`))),
    ].join(" ");
});

/** The packs whose curses the game has. */
export const regionalPacks = computed(regions, (where): AreaPack[] =>
    AREA_PACKS.filter((x) => holds(where, x.id)),
);

/**
 * The regional curses of the game, also those switched off. None anywhere
 * else, and none before they are loaded.
 */
export const localCards = computed([regions, areaCards], (where, cards) =>
    cards.filter((c) =>
        holds(where, c.region ? `${c.pack}/${c.region}` : c.pack!),
    ),
);

/** The curses to choose from. One which was played is known everywhere. */
export const curseChoice = computed(
    [localCards, houseRules],
    (local, { cardsOff = [], xCurses }) =>
        [...CURSES, ...local].filter(
            (c) => !cardsOff.includes(c.id) && (c.set !== "expert" || xCurses),
        ),
);

/** A regional card while the game is elsewhere: nothing shows of it. */
export const isElsewhere = (id: string | undefined) =>
    areaCards.get().some((c) => c.id === id) &&
    !localCards.get().some((c) => c.id === id);
