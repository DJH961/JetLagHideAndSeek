/** The walkable streets of the searched zone, loaded once in the background. */
import * as turf from "@turf/turf";
import { atom } from "nanostores";

import { searchState, stationSearch } from "@/lib/searchStation";
import { CacheType, getOverpassData } from "@/maps/api";

/** Every street as latitude and longitude. */
export const walkStreets = atom<[lat: number, lng: number][][]>([]);

const KINDS =
    "primary|secondary|tertiary|unclassified|residential|living_street|pedestrian|footway|path|steps|service|track|cycleway|road";
/** The streets of a zone wider than this would be a big download. */
const MOST_KM = 5;

/** Pavements and crossings belong to the street they are at. */
export const streetsQuery = ([west, south, east, north]: number[]) => {
    // The same few digits on every phone and every day: one entry in the cache
    const down = (x: number) => (Math.floor(x * 1000 - 0.3) / 1000).toFixed(3);
    const up = (x: number) => (Math.ceil(x * 1000 + 0.3) / 1000).toFixed(3);
    return `[out:json][timeout:25];way["highway"~"^(${KINDS})$"]["area"!="yes"]["footway"!~"^(sidewalk|crossing)$"](${down(south)},${down(west)},${up(north)},${up(east)});out skel geom;`;
};

export const streetsOf = (data: any): [number, number][][] =>
    (data?.elements ?? [])
        .filter((x: any) => x.type === "way" && x.geometry?.length > 1)
        .map((x: any) => x.geometry.map((p: any) => [p.lat, p.lon]));

let loaded = "";
let request: AbortController | null = null;

const load = async () => {
    const search = stationSearch.get();
    const found = searchState.get();
    if (!search || search.hider) {
        request?.abort();
        request = null;
        return;
    }
    if (found?.state !== "ready") return;
    const box = turf.bbox(found.zone);
    const [west, south, east, north] = box;
    if (turf.distance([west, south], [east, north]) > MOST_KM * 1.5) return;
    const query = streetsQuery(box);
    if (query === loaded) return;
    request?.abort();
    const mine = (request = new AbortController());
    loaded = query;
    walkStreets.set([]);
    try {
        const data = await getOverpassData(
            query,
            undefined,
            CacheType.ZONE_CACHE,
            { signal: mine.signal, priority: "low", quiet: true },
        );
        if (loaded === query) walkStreets.set(streetsOf(data));
    } catch {
        // The measured way stays; once more when the phone is online again
        if (loaded === query) loaded = "";
    }
};

export const startWalkStreets = () => {
    const stops = [
        searchState.listen(() => void load()),
        stationSearch.listen(() => void load()),
    ];
    const again = () => void load();
    window.addEventListener("online", again);
    again();
    return () => {
        stops.forEach((stop) => stop());
        window.removeEventListener("online", again);
    };
};
