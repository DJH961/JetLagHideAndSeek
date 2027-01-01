/**
 * The zones of an area pack from its `zones.json`, so questions about them need
 * no map server. Zones share their simplified border lines, so neighbours never
 * overlap or leave a gap. How the file is made: `scripts/areas/build_zones.py`.
 */
import * as turf from "@turf/turf";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import _ from "lodash";
import osmtogeojson from "osmtogeojson";

import {
    AREA_PACKS,
    type AreaPack,
    hasAreaFile,
    inPack,
    levelPackAt,
    loadAreaFile,
    metresToBorder,
    packById,
} from "@/lib/areas";
import { polyGeoJSON } from "@/lib/context";

import type { Shape } from "./nearestShape";

type Zone = Feature<Polygon | MultiPolygon, { name: string; level: number }>;

/** Border lines in a row, negative where one runs backwards. */
type RefRing = number[];
/** The outer ring first, then holes. Zones lie to the left of their rings. */
type RefPolygon = RefRing[];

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
    /**
     * Lines which only tell zones apart and are no borders: those nobody
     * agreed on, and the edge of the data.
     */
    open?: number[];
    /** By level: what `areaDivision` needs where lines are open. */
    divisions?: Record<
        string,
        {
            /** Zones which `zones` here replace. */
            without: number[];
            zones: RefPolygon[][];
            outline: RefPolygon[];
        }
    >;
    /** Countries without water that nobody agreed on. */
    land?: { name: string; polygons: RefPolygon[] }[];
}

const hasZones = (pack: AreaPack) => !!pack.zones && hasAreaFile(pack, "zones");

type Drawn = NonNullable<ReturnType<typeof polyGeoJSON.get>>;
const within = new WeakMap<Drawn, Map<string, boolean>>();

/**
 * A pack across borders has countries only as far as its own area needs them,
 * so a game which goes beyond it asks the map server.
 */
const isEnough = (pack: AreaPack) => {
    if (pack.country) return true;
    const area = polyGeoJSON.get();
    if (!area) return false;
    if (!within.has(area)) within.set(area, new Map());
    const known = within.get(area)!;
    if (!known.has(pack.id)) {
        known.set(
            pack.id,
            turf
                .coordAll(area)
                .every(
                    ([lng, lat]) =>
                        inPack(pack, lat, lng) ||
                        metresToBorder(pack, lat, lng) < 1,
                ),
        );
    }
    return known.get(pack.id)!;
};

/** The pack whose own zones answer questions about this point. */
export const zonePackAt = (lat: number, lng: number) => {
    const pack = levelPackAt(lat, lng);
    return pack && hasZones(pack) && isEnough(pack) ? pack : undefined;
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

/**
 * The zone with this OpenStreetMap relation, if a pack has it. Not from packs
 * across borders, as these may have only a part of it.
 */
export const areaZoneById = async (id: number) => {
    for (const pack of AREA_PACKS.filter((x) => x.country && hasZones(x))) {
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
    const { zones, ways, open = [] } = await loadFile(pack);
    const refs = _.difference(
        zones
            .filter((zone) => zone.level === level)
            .flatMap(({ outer, inner = [] }) => [...outer, ...inner]),
        open,
    );
    return turf.multiLineString(
        _.uniq(refs).map((ref) => _.chunk(ways[ref], 2)),
    );
}, levelKey);

const pathOf = (ways: ZoneFile["ways"], ref: number) => {
    const path = _.chunk(ways[Math.abs(ref)], 2) as [number, number][];
    return ref < 0 ? path.reverse() : path;
};

const ringOf = (ways: ZoneFile["ways"], refs: RefRing) => {
    const ring = refs.flatMap((ref) => pathOf(ways, ref).slice(1));
    return [ring[ring.length - 1], ...ring];
};

/**
 * Metres to either side of a border which ends within a zone, such as at a
 * lake. Without a width it would be lost as the zone is shrunk.
 */
const HALF_WIDTH = 5;

/** Moves a line to its left. */
const beside = (path: [number, number][]) => {
    const north = 111_195;
    const east = north * Math.cos((path[0][1] * Math.PI) / 180);
    const sides = path.slice(1).map(([x, y], i) => {
        const dx = (x - path[i][0]) * east;
        const dy = (y - path[i][1]) * north;
        const length = Math.hypot(dx, dy) || 1;
        return [-dy / length, dx / length];
    });
    return path.map(([x, y], i): [number, number] => {
        const [ax, ay] = sides[i - 1] ?? sides[i];
        const [bx, by] = sides[i] ?? sides[i - 1];
        // Farther out at a corner, so that both sides stay as far away
        const far = HALF_WIDTH / Math.max(0.5, (1 + ax * bx + ay * by) / 2);
        return [
            x + (((ax + bx) / 2) * far) / east,
            y + (((ay + by) / 2) * far) / north,
        ];
    });
};

const joinedZone = (ways: ZoneFile["ways"], polygons: RefPolygon[]) => {
    const refs = new Set(polygons.flat(2));
    return turf.multiPolygon(
        polygons.map((rings) =>
            rings.map((ring) => {
                if (!ring.some((ref) => refs.has(-ref))) {
                    return ringOf(ways, ring);
                }
                const path = ring.flatMap((ref) =>
                    refs.has(-ref)
                        ? beside(pathOf(ways, ref))
                        : pathOf(ways, ref),
                );
                return [...path, path[0]];
            }),
        ),
    );
};

/**
 * The zones of a level with the outline around all of them. Where a line
 * between two zones is no border, they are one zone here.
 */
export const areaDivision = _.memoize(async (pack: string, level: number) => {
    const { zones, ways, divisions } = await loadFile(pack);
    const own = divisions?.[level];
    if (own) {
        const kept = (await zonesOf(pack, level)).filter(
            ({ id }) => !own.without.includes(Number(`${id}`.split("/")[1])),
        );
        return {
            zones: [...kept, ...own.zones.map((x) => joinedZone(ways, x))],
            outline: turf.multiPolygon(
                own.outline.map((rings) => rings.map((x) => ringOf(ways, x))),
            ),
        };
    }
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

/**
 * The countries of a pack for "the nearest foreign one", where it knows them
 * well enough: only the land where nobody agreed on the water.
 */
export const areaCountries = _.memoize(
    async (pack: string): Promise<Shape[] | undefined> => {
        const { land, ways } = await loadFile(pack);
        return land?.map(({ name, polygons }) => ({
            name,
            polygons: polygons.map((rings) =>
                rings.map((ring) => ringOf(ways, ring)),
            ),
        }));
    },
);

/** The same as shapes, always one list, by which other work is kept. */
export const areaLands = _.memoize(async (pack: string) => {
    const all = await areaCountries(pack);
    return all && all.length > 1
        ? all.map(({ polygons }) => turf.multiPolygon(polygons))
        : null;
});
