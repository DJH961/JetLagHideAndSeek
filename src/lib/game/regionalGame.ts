/**
 * The regional game: questions and photos of the place itself, and which of
 * the usual ones it switches. The choice is kept by area pack in the house
 * rules and counts only while the game is played there; see `isAsked`.
 */
import * as turf from "@turf/turf";
import { computed } from "nanostores";

import { AREA_PACKS, type AreaPack, shareInPack } from "@/lib/areas";
import {
    additionalMapGeoLocations,
    mapGeoJSON,
    mapGeoLocation,
    polyGeoJSON,
} from "@/lib/context";
import type { readGameArea } from "@/lib/share/mapState";
import type { OpenStreetMap } from "@/maps/api";

import type { HouseRules } from "./model";
import {
    isAsked,
    isRegional,
    readRegionFrom,
    regionalStart,
    regionOn,
} from "./rules";

/** The place as a box; its middle is lat first, and so is its extent. */
const boxOf = ({ properties, geometry }: OpenStreetMap) => {
    const [lat, lng] = geometry.coordinates;
    const [y1, x1, y2, x2] =
        properties.extent?.length === 4
            ? (properties.extent as number[])
            : [lat, lng, lat, lng];
    return turf.bboxPolygon([
        Math.min(x1, x2),
        Math.min(y1, y2),
        Math.max(x1, x2),
        Math.max(y1, y2),
    ]);
};

/** The places of a game as boxes, for as long as no border is loaded. */
const boxesOf = (
    place: OpenStreetMap,
    more: { added: boolean; location: OpenStreetMap }[],
) =>
    turf.featureCollection(
        [place, ...more.filter((x) => x.added).map((x) => x.location)].map(
            boxOf,
        ),
    );

/**
 * The ids of the packs with curses or questions of their own which the game
 * belongs to: most of its area lies there. An area which only reaches in, or
 * mostly lies elsewhere, has none.
 */
export const homes = computed(
    [mapGeoJSON, polyGeoJSON, mapGeoLocation, additionalMapGeoLocations],
    (loaded, drawn, place, more): string => {
        const known = drawn ?? loaded;
        const area = known?.features.length ? known : boxesOf(place, more);
        return AREA_PACKS.filter(
            (x) => (x.cards || x.questions) && shareInPack(x, area) > 0.5,
        )
            .map((x) => x.id)
            .join(" ");
    },
);

/** The pack whose regional questions the game can have, else null. */
export const regionHere = computed(
    homes,
    (where): AreaPack | null =>
        AREA_PACKS.find(
            (x) => x.questions && where.split(" ").includes(x.id),
        ) ?? null,
);

readRegionFrom(() => regionHere.get());

type Regional = Pick<HouseRules, "regional">;
type Choice = NonNullable<HouseRules["regional"]>[string];

const withChoice = (
    { regional }: Regional,
    id: string,
    { on, picks = {} }: Choice,
): Regional => {
    const all = { ...regional };
    delete all[id];
    const own = Object.keys(picks).length > 0;
    // Kept also when off, or the preset would switch it on again
    all[id] = { on, ...(own && { picks }) };
    return { regional: all };
};

/** The rules with the regional game on or off; its switches are kept. */
export const switchRegion = (
    rules: Regional,
    pack: AreaPack,
    on: boolean,
): Regional => withChoice(rules, pack.id, { ...rules.regional?.[pack.id], on });

/** Sets switches of the regional game; only what differs is kept. */
export const pickRegional = (
    rules: Pick<HouseRules, "regional" | "picks" | "extras">,
    pack: AreaPack,
    subjects: string[],
    on: boolean,
): Regional => {
    const choice = rules.regional?.[pack.id] ?? { on: true };
    const picks = { ...choice.picks };
    for (const subject of subjects) {
        delete picks[subject];
        const start =
            regionalStart(pack, subject) ??
            isAsked(subject, { ...rules, regional: undefined });
        if (start !== on) picks[subject] = on;
    }
    return withChoice(rules, pack.id, { ...choice, picks });
};

/** The regional game a switch of this question belongs to, else null. */
export const regionOf = (subject: string, rules: Regional) => {
    const pack = regionOn(rules);
    return pack &&
        (isRegional(pack, subject) ||
            rules.regional![pack.id].picks?.[subject] !== undefined)
        ? pack
        : null;
};

/**
 * Packs with questions which an area touches. Told by what all phones have of
 * it, never by a border which only some have loaded yet.
 */
export const regionsNear = ({
    location,
    additionalLocations,
    polygon,
}: ReturnType<typeof readGameArea>): AreaPack[] => {
    const area = polygon?.features.length
        ? polygon
        : location && boxesOf(location, additionalLocations);
    return area
        ? AREA_PACKS.filter(
              (x) => x.questions && shareInPack(x, area as any) > 0,
          )
        : [];
};

/** By pack what differs: "+tentacles:cinema"; undefined while all are off. */
export const regionalCodes = (
    { regional }: Regional,
    packs: AreaPack[],
): Record<string, string[]> | undefined => {
    const on = packs.filter((x) => regional?.[x.id]?.on);
    return on.length
        ? Object.fromEntries(
              on.map(({ id }) => [
                  id,
                  Object.entries(regional![id].picks ?? {})
                      .map(([subject, is]) => `${is ? "+" : "-"}${subject}`)
                      .sort(),
              ]),
          )
        : undefined;
};
