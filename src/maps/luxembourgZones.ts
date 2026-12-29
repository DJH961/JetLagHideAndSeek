import * as turf from "@turf/turf";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import _ from "lodash";
import osmtogeojson from "osmtogeojson";

/*
 * Luxembourg's zones from the file that comes with the app, so questions about
 * them need no map server. Zones share their border lines, simplified to 5 m,
 * so neighbours never overlap or leave a gap.
 */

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

const loadFile = _.once(
    async () =>
        (await import("./luxembourg-zones.json"))
            .default as unknown as ZoneFile,
);

const points = (flat: number[]) =>
    _.chunk(flat, 2).map(([lon, lat]) => ({ lon, lat }));

const zonesOf = _.memoize(async (level: number): Promise<Zone[]> => {
    const { zones, ways } = await loadFile();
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
});

/** The zone of a level around a point, if there is one. */
export const luxembourgZoneAt = async (
    lat: number,
    lng: number,
    level: number,
) =>
    (await zonesOf(level)).find((zone) =>
        turf.booleanPointInPolygon([lng, lat], zone),
    );

/** The zone with this OpenStreetMap relation, if it is one of Luxembourg's. */
export const luxembourgZoneById = async (id: number) => {
    const found = (await loadFile()).zones.find((zone) => zone.id === id);
    return (
        found &&
        (await zonesOf(found.level)).find(
            (zone) => String(zone.id) === `relation/${id}`,
        )
    );
};

/** All zones of a level whose name starts with `letter`. */
export const luxembourgZonesByLetter = async (level: number, letter: string) =>
    (await zonesOf(level)).filter((zone) =>
        zone.properties.name.startsWith(letter),
    );

/** Every border between or around the zones of a level. */
export const luxembourgBorders = _.memoize(async (level: number) => {
    const { zones, ways } = await loadFile();
    const refs = _.uniq(
        zones
            .filter((zone) => zone.level === level)
            .flatMap(({ outer, inner = [] }) => [...outer, ...inner]),
    );
    return turf.multiLineString(refs.map((ref) => _.chunk(ways[ref], 2)));
});

/** The zones of a level with the outline around all of them. */
export const luxembourgDivision = _.memoize(async (level: number) => {
    const { zones, ways } = await loadFile();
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
    return { zones: await zonesOf(level), outline };
});
