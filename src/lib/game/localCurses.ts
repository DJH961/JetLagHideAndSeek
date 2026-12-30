/** Which cards of an area pack belong to the game, and where it is played. */
import * as turf from "@turf/turf";
import { computed } from "nanostores";

import { AREA_PACKS, type AreaPack, inPack, readyPackOf } from "@/lib/areas";
import { mapGeoJSON, mapGeoLocation, polyGeoJSON } from "@/lib/context";

import { type CurseCard, CURSES } from "./curses";
import { houseRules } from "./ledger";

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

const belongs = (c: CurseCard, where: string) =>
    holds(where, c.region ? `${c.pack}/${c.region}` : c.pack!);

/** The curses to choose from. One which was played is known everywhere. */
export const curseChoice = computed(
    [playedIn, houseRules],
    (where, { cardsOff = [], xCurses }) =>
        CURSES.filter((c) =>
            c.set === "area"
                ? belongs(c, where) && !cardsOff.includes(c.id)
                : c.set !== "expert" || xCurses,
        ),
);

/** The cards of the place played in, also those switched off. */
export const localCards = computed(playedIn, (where) =>
    CURSES.filter((c) => c.set === "area" && belongs(c, where)),
);

/** The local cards under their headings: the pack's, then those of its parts. */
export const areaCardSets = (found: CurseCard[]) =>
    AREA_PACKS.filter((x) => x.cards?.length).flatMap((pack) => {
        const own = found.filter((c) => c.pack === pack.id);
        return [
            { title: pack.name, list: own.filter((c) => !c.region) },
            ...Object.entries(pack.cardRegions ?? {}).map(
                ([region, { label }]) => ({
                    title: label,
                    list: own.filter((c) => c.region === region),
                }),
            ),
        ];
    });
