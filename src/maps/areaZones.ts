/**
 * The zones of an area pack from its `zones.json`, so questions about them need
 * no map server. Zones share their border lines, simplified to 5 m, so
 * neighbours never overlap or leave a gap.
 */
import * as turf from "@turf/turf";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import _ from "lodash";
import osmtogeojson from "osmtogeojson";

import {
    AREA_PACKS,
    type AreaPack,
    hasAreaFile,
    levelPackAt,
    loadAreaFile,
    packById,
} from "@/lib/areas";

type Zone = Feature<Polygon | MultiPolygon, { name: string; level: number }>;

interface ZoneFile {
    zones: {
        id: number;
        level: number;
        name: string;
        /** The border lines in `ways` that make up the zone. */
        outer: number[];
        inner?: number[];
    }[];
    /** Longitude and latitude in turn. */
    ways: Record<string, number[]>;
}

const hasZones = (pack: AreaPack) => !!pack.zones && hasAreaFile(pack, "zones");

/** The pack whose own zones answer questions about this point. */
export const zonePackAt = (lat: number, lng: number) => {
    const pack = levelPackAt(lat, lng);
    return pack && hasZones(pack) ? pack : undefined;
};

const loadFile = _.memoize(
    async (id: string) =>
        (await loadAreaFile(packById(id)!, "zones")) as ZoneFile,
);

const points = (flat: number[]) =>
    _.chunk(flat, 2).map(([lon, lat]) => ({ lon, lat }));

const levelKey = (id: string, level: number) => `${id} ${level}`;

const zonesOf = _.memoize(
    async (id: string, level: number): Promise<Zone[]> => {
        const { zones, ways } = await loadFile(id);
        const member = (role: string) => (ref: number) => ({
            type: "way",
            ref,
            role,
            geometry: points(ways[ref]),
        });
        const elements = zones
            .filter((zone) => zone.level === level)
            .map(({ id, name, outer, inner = [] }) => ({
                type: "relation",
                id,
                tags: { type: "boundary", name, level },
                members: [
                    ...outer.map(member("outer")),
                    ...inner.map(member("inner")),
                ],
            }));
        return osmtogeojson({ elements }).features.filter((x) =>
            /Polygon/.test(x.geometry.type),
        ) as Zone[];
    },
    levelKey,
);

/** The zone of a level around a point, if there is one. */
export const areaZoneAt = async (
    pack: string,
    lat: number,
    lng: number,
    level: number,
) =>
    (await zonesOf(pack, level)).find((zone) =>
        turf.booleanPointInPolygon([lng, lat], zone),
    );

/** The zone with this OpenStreetMap relation, if a pack has it. */
export const areaZoneById = async (id: number) => {
    for (const pack of AREA_PACKS.filter(hasZones)) {
        const found = (await loadFile(pack.id)).zones.find(
            (zone) => zone.id === id,
        );
        if (!found) continue;
        return (await zonesOf(pack.id, found.level)).find(
            (zone) => String(zone.id) === `relation/${id}`,
        );
    }
};

/** All zones of a level whose name starts with `letter`. */
export const areaZonesByLetter = async (
    pack: string,
    level: number,
    letter: string,
) =>
    (await zonesOf(pack, level)).filter((zone) =>
        zone.properties.name.startsWith(letter),
    );

/** Every border between or around the zones of a level. */
export const areaBorders = _.memoize(async (pack: string, level: number) => {
    const { zones, ways } = await loadFile(pack);
    const refs = _.uniq(
        zones
            .filter((zone) => zone.level === level)
            .flatMap(({ outer, inner = [] }) => [...outer, ...inner]),
    );
    return turf.multiLineString(refs.map((ref) => _.chunk(ways[ref], 2)));
}, levelKey);

/** The zones of a level with the outline around all of them. */
export const areaDivision = _.memoize(async (pack: string, level: number) => {
    const { zones, ways } = await loadFile(pack);
    const used = _.countBy(
        zones
            .filter((zone) => zone.level === level)
            .flatMap(({ outer, inner = [] }) => [...outer, ...inner]),
    );
    const members = Object.keys(used)
        // Between two zones a border belongs to both
        .filter((ref) => used[ref] === 1)
        .map((ref) => ({
            type: "way",
            ref: Number(ref),
            role: "outer",
            geometry: points(ways[ref]),
        }));
    const [outline] = osmtogeojson({
        elements: [
            {
                type: "relation",
                id: 1,
                tags: { type: "boundary" },
                members,
            },
        ],
    }).features.filter((x) => /Polygon/.test(x.geometry.type)) as Zone[];
    return { zones: await zonesOf(pack, level), outline };
}, levelKey);
