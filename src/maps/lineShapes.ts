/**
 * The way of a line along rails and streets from the map server, for areas
 * without shipped lines. Only asked for lines which are switched on, and kept
 * per direction like other map data.
 */
import _ from "lodash";

import { CacheType, getOverpassData, storeOverpass } from "@/maps/api";
import type { LineWay } from "@/maps/areaLines";
import type { Line } from "@/maps/lines";

const PER_QUERY = 20;

const query = (ids: string | number) =>
    `[out:json][timeout:25];relation(${ids});out geom;`;

/** Only the ways, without platforms, to keep the cache small. */
const slim = (relation: any) => ({
    type: "relation",
    id: relation.id as number,
    members: ((relation.members ?? []) as any[])
        .filter(
            (m) =>
                m.type === "way" &&
                !String(m.role).startsWith("platform") &&
                m.geometry,
        )
        .map((m) => ({
            type: "way",
            geometry: (m.geometry as any[])
                .filter(Boolean)
                .map(({ lat, lon }) => ({
                    lat: _.round(lat, 5),
                    lon: _.round(lon, 5),
                })),
        })),
});

const wayOf = (relation: any): LineWay | null => {
    const main = ((relation?.members ?? []) as any[])
        .filter((m) => m.type === "way" && m.geometry?.length > 1)
        .map((m) =>
            (m.geometry as { lat: number; lon: number }[]).map(
                (p): [number, number] => [p.lat, p.lon],
            ),
        );
    return main.length ? { main, branches: [] } : null;
};

/** By line id; a line the server does not give is left out. */
export const loadLineShapes = async (
    lines: Line[],
    signal?: AbortSignal,
): Promise<Map<string, LineWay>> => {
    const found = new Map<number, any>();
    const missing: number[] = [];
    for (const { route } of lines) {
        const kept = await getOverpassData(
            query(route.id),
            undefined,
            undefined,
            { signal, cachedOnly: true },
        );
        if (kept) found.set(route.id, kept.elements[0]);
        else missing.push(route.id);
    }
    for (const ids of _.chunk(_.sortBy(missing), PER_QUERY)) {
        const { elements } = await getOverpassData(
            query(`id:${ids.join(",")}`),
            undefined,
            undefined,
            { signal, priority: "low" },
        );
        for (const element of elements as any[]) {
            if (element?.type !== "relation") continue;
            const relation = slim(element);
            found.set(relation.id, relation);
            await storeOverpass(
                query(relation.id),
                CacheType.CACHE,
                JSON.stringify({ elements: [relation] }),
            );
        }
    }
    const ways = new Map<string, LineWay>();
    for (const line of lines) {
        const way = wayOf(found.get(line.route.id));
        if (way) ways.set(line.id, way);
    }
    return ways;
};
