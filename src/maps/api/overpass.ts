import * as turf from "@turf/turf";
import type { FeatureCollection, MultiPolygon, Position } from "geojson";
import _ from "lodash";
import osmtogeojson from "osmtogeojson";

import {
    additionalMapGeoLocations,
    mapGeoLocation,
    overpassCustomHost,
    overpassHost,
    polyGeoJSON,
} from "@/lib/context";
import { areaZoneAt, areaZoneById, zonePackAt } from "@/maps/areaZones";
import { safeUnion } from "@/maps/geo-utils";

import { rethrowLoadFailure, throwIfAborted } from "./abort";
import {
    cachedRequest,
    cacheFetch,
    deleteCached,
    readCache,
    supplyCache,
} from "./cache";
import { OVERPASS_HOSTS } from "./constants";
import { hasRuntimeError, requestOverpass } from "./request";
import type {
    AdditionalMapGeoLocations,
    OpenStreetMap,
    QuestionSpecificLocation,
    RequestOptions,
} from "./types";
import { CacheType, OverpassError } from "./types";

const overpassBases = () => {
    const allHostUrls: string[] = Object.values(OVERPASS_HOSTS);
    const selectedHost = overpassHost.get();
    const primary =
        selectedHost === "custom"
            ? overpassCustomHost.get() || allHostUrls[0]
            : selectedHost || allHostUrls[0];
    return [primary, ...allHostUrls.filter((h) => h !== primary)];
};

/** The response's data, or null when it is unusable. */
const usableData = async (response: Response): Promise<any> => {
    try {
        const data = await response.json();
        if (!hasRuntimeError(data) && Array.isArray(data.elements)) {
            return data;
        }
    } catch {
        // A damaged cache entry
    }
    return null;
};

/** `keyBase` is the host under whose URL the response is cached. */
export const fetchOverpass = async (
    query: string,
    cacheType: CacheType,
    { signal, cachedOnly, onData, priority, quiet }: RequestOptions,
    keyBase?: string,
): Promise<any> => {
    const encodedQuery = encodeURIComponent(query);
    const urls = overpassBases().map((base) => `${base}?data=${encodedQuery}`);
    const key = keyBase ? `${keyBase}?data=${encodedQuery}` : urls[0];
    const use = (data: any) => {
        onData?.({
            query,
            cacheType,
            fixedHost: keyBase !== undefined,
            text: JSON.stringify(data),
        });
        return data;
    };

    if (cachedOnly) {
        const response = await readCache(key, cacheType);
        throwIfAborted(signal);
        if (!response) return null;
        const data = await usableData(response);
        if (data) return use(data);
        await deleteCached(key, cacheType);
        return null;
    }

    // Loaded while another host was chosen in the settings
    if (!keyBase && !(await readCache(key, cacheType))) {
        for (const url of urls.slice(1)) {
            const kept = await readCache(url, cacheType);
            const data = kept && (await usableData(kept));
            throwIfAborted(signal);
            if (data) return use(data);
        }
    }

    for (let attempt = 0; ; attempt++) {
        const response = await cachedRequest(
            key,
            cacheType,
            // Preparing collects its data and shows its failures itself
            (s) =>
                requestOverpass(urls, s, {
                    quiet: quiet ?? onData !== undefined,
                    priority: priority ?? (onData ? "low" : "normal"),
                }),
            { signal },
        );
        const data = await usableData(response);
        if (data) return use(data);
        await deleteCached(key, cacheType);
        if (attempt > 0) {
            throw new OverpassError("Overpass returned unusable data.");
        }
    }
};

/** Asks without caching or an error message. Null when no host has an answer. */
export const requestQuietly = async (query: string, signal: AbortSignal) => {
    const urls = overpassBases().map(
        (base) => `${base}?data=${encodeURIComponent(query)}`,
    );
    try {
        return await usableData(
            await requestOverpass(urls, signal, { quiet: true }),
        );
    } catch {
        throwIfAborted(signal);
        return null;
    }
};

/**
 * Caches a response obtained elsewhere under the address this phone would ask
 * for `query`. False when it could not be stored.
 */
export const storeOverpass = async (
    query: string,
    cacheType: CacheType,
    text: string,
    fixedHost = false,
) => {
    const base = fixedHost
        ? Object.values(OVERPASS_HOSTS)[0]
        : overpassBases()[0];
    const key = `${base}?data=${encodeURIComponent(query)}`;
    await supplyCache(key, new Response(text), cacheType);
    return !!(await readCache(key, cacheType));
};

export const getOverpassData = async (
    query: string,
    loadingText?: string,
    cacheType: CacheType = CacheType.CACHE,
    options: RequestOptions = {},
) =>
    fetchOverpass(query, cacheType, {
        ...options,
        loadingText: options.loadingText ?? loadingText,
    });

export const determineGeoJSON = async (
    osmId: string,
    osmTypeLetter: "W" | "R" | "N",
    options: RequestOptions = {},
): Promise<any> => {
    // Known without a map server, which may be down when somebody joins
    const own =
        osmTypeLetter === "R"
            ? await areaZoneById(Number(osmId)).catch(() => undefined)
            : undefined;
    if (own) return turf.featureCollection([own]);
    const osmTypeMap: { [key: string]: string } = {
        W: "way",
        R: "relation",
        N: "node",
    };
    const osmType = osmTypeMap[osmTypeLetter];
    const query = `[out:json];${osmType}(${osmId});out geom;`;
    const data = await getOverpassData(
        query,
        "Loading map data...",
        CacheType.PERMANENT_CACHE,
        options,
    );
    const geo = osmtogeojson(data);
    return {
        ...geo,
        features: geo.features.filter(
            (feature: any) => feature.geometry.type !== "Point",
        ),
    };
};

export const findAdminBoundary = async (
    latitude: number,
    longitude: number,
    adminLevel: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10,
    options: RequestOptions = {},
): Promise<any> => {
    const pack = zonePackAt(latitude, longitude);
    if (pack) {
        return areaZoneAt(pack.id, latitude, longitude, adminLevel);
    }
    const query = `
[out:json];
is_in(${latitude}, ${longitude})->.a;
rel(pivot.a)["admin_level"="${adminLevel}"];
out geom;
    `;
    const data = await getOverpassData(
        query,
        "Determining matching zone...",
        CacheType.CACHE,
        options,
    );
    return osmtogeojson(data).features?.[0];
};

export const fetchCoastline = async (options: RequestOptions = {}) => {
    try {
        const response = await cacheFetch(
            import.meta.env.BASE_URL + "/coastline50.geojson",
            options.loadingText ?? "Fetching coastline data...",
            CacheType.PERMANENT_CACHE,
            options.signal,
        );
        if (!response.ok) throw new Error(`${response.status}`);
        return await response.json();
    } catch (error) {
        rethrowLoadFailure(error);
        throw new OverpassError("Could not load the coastline data.");
    }
};

export const trainLineNodeFinder = async (
    node: string,
    options: RequestOptions = {},
): Promise<number[]> => {
    const nodeId = node.split("/")[1];
    const tagQuery = `
[out:json];
node(${nodeId});
wr(bn);
out tags;
`;
    const tagData = await getOverpassData(
        tagQuery,
        "Finding train line...",
        CacheType.CACHE,
        options,
    );
    const query = `
[out:json];
(
${tagData.elements
    .map((element: any) => {
        if (
            !element.tags.name &&
            !element.tags["name:en"] &&
            !element.tags.network
        )
            return "";
        let query = "";
        if (element.tags.name) query += `wr["name"="${element.tags.name}"];`;
        if (element.tags["name:en"])
            query += `wr["name:en"="${element.tags["name:en"]}"];`;
        if (element.tags["network"])
            query += `wr["network"="${element.tags["network"]}"];`;
        return query;
    })
    .join("\n")}
);
out geom;
`;
    const data = await getOverpassData(
        query,
        "Finding train lines...",
        CacheType.CACHE,
        options,
    );
    const geoJSON = osmtogeojson(data);
    const nodes: number[] = [];
    geoJSON.features.forEach((feature: any) => {
        if (feature && feature.id && feature.id.startsWith("node")) {
            nodes.push(parseInt(feature.id.split("/")[1]));
        }
    });
    data.elements.forEach((element: any) => {
        if (element && element.type === "node") {
            nodes.push(element.id);
        } else if (element && element.type === "way") {
            nodes.push(...element.nodes);
        }
    });
    const uniqNodes = _.uniq(nodes);
    return uniqNodes;
};

export const findPlacesInZone = async (
    filter: string,
    loadingText?: string,
    searchType:
        | "node"
        | "way"
        | "relation"
        | "nwr"
        | "nw"
        | "wr"
        | "nr"
        | "area" = "nwr",
    outType: "center" | "geom" = "center",
    alternatives: string[] = [],
    timeoutDuration: number = 0,
    options: RequestOptions = {},
) => {
    let query = "";
    const $polyGeoJSON = polyGeoJSON.get();
    // Parts of a drawn area are asked for one by one: a filter takes one ring
    const drawn: Position[][][] = $polyGeoJSON
        ? $polyGeoJSON.features.flatMap(({ geometry }) =>
              geometry.type === "Polygon"
                  ? [geometry.coordinates]
                  : geometry.coordinates,
          )
        : [];
    if ($polyGeoJSON) {
        const searches = drawn.map(([outline]) => {
            const ring = outline.map(([lng, lat]) => `${lat} ${lng}`).join(" ");
            return `
${searchType}${filter}(poly:"${ring}");
${alternatives.map((x) => `${searchType}${x}(poly:"${ring}");`).join("\n")}`;
        });
        // One area is asked for as always, so that prepared data still fits
        query = `
[out:json]${timeoutDuration != 0 ? `[timeout:${timeoutDuration}]` : ""};
(${searches.join("")}
);
out ${outType};
`;
    } else {
        const primaryLocation = mapGeoLocation.get();
        const additionalLocations = additionalMapGeoLocations
            .get()
            .filter((entry) => entry.added)
            .map((entry) => entry.location);
        const allLocations = [primaryLocation, ...additionalLocations];
        const relationToAreaBlocks = allLocations
            .map((loc, idx) => {
                const regionVar = `.region${idx}`;
                return `relation(${loc.properties.osm_id});map_to_area->${regionVar};`;
            })
            .join("\n");
        const searchBlocks = allLocations
            .map((_, idx) => {
                const regionVar = `area.region${idx}`;
                const altQueries =
                    alternatives.length > 0
                        ? alternatives
                              .map(
                                  (alt) => `${searchType}${alt}(${regionVar});`,
                              )
                              .join("\n")
                        : "";
                return `
            ${searchType}${filter}(${regionVar});
            ${altQueries}
          `;
            })
            .join("\n");
        query = `
        [out:json]${timeoutDuration !== 0 ? `[timeout:${timeoutDuration}]` : ""};
        ${relationToAreaBlocks}
        (
        ${searchBlocks}
        );
        out ${outType};
        `;
    }
    const data = await getOverpassData(
        query,
        loadingText,
        CacheType.ZONE_CACHE,
        options,
    );
    if (!data) return null;
    const holes = drawn.flatMap((rings) => rings.slice(1));
    if (holes.length > 0 && data.elements) {
        const gaps = holes.map((ring) => turf.polygon([ring]));
        data.elements = data.elements.filter((el: any) => {
            const { lat, lon } = el.center ?? el;
            // Lines and areas are cut on the map
            if (typeof lon !== "number" || typeof lat !== "number") return true;
            return !gaps.some((x) => turf.booleanPointInPolygon([lon, lat], x));
        });
    }
    // The outlines to subtract are needed even when only looking in the cache
    const outlineOptions = { ...options, cachedOnly: false };
    const subtractedEntries = additionalMapGeoLocations
        .get()
        .filter((e) => !e.added);
    const subtractedPolygons = subtractedEntries.map((entry) => entry.location);
    if (subtractedPolygons.length > 0 && data && data.elements) {
        const turfPolys = await Promise.all(
            subtractedPolygons.map(
                async (location) =>
                    turf.combine(
                        await determineGeoJSON(
                            location.properties.osm_id.toString(),
                            location.properties.osm_type,
                            outlineOptions,
                        ),
                    ).features[0],
            ),
        );
        data.elements = data.elements.filter((el: any) => {
            const lon = el.center ? el.center.lon : el.lon;
            const lat = el.center ? el.center.lat : el.lat;
            if (typeof lon !== "number" || typeof lat !== "number")
                return false;
            const pt = turf.point([lon, lat]);
            return !turfPolys.some((poly) =>
                turf.booleanPointInPolygon(pt, poly as any),
            );
        });
    }
    return data;
};

export const findPlacesSpecificInZone = async (
    location: `${QuestionSpecificLocation}`,
    options: RequestOptions = {},
) => {
    const locations = (
        await findPlacesInZone(
            location,
            `Finding ${
                location === '["brand:wikidata"="Q38076"]'
                    ? "McDonald's"
                    : "7-Elevens"
            }...`,
            "nwr",
            "center",
            [],
            0,
            options,
        )
    ).elements;
    return turf.featureCollection(
        locations.map((x: any) =>
            turf.point([
                x.center ? x.center.lon : x.lon,
                x.center ? x.center.lat : x.lat,
            ]),
        ),
    );
};

/** The boundary of the game area, or of another one before it is chosen. */
export const determineMapBoundaries = async (
    options: RequestOptions = {},
    area?: {
        location: OpenStreetMap | null;
        additionalLocations: AdditionalMapGeoLocations[];
    },
) => {
    const base = area?.location ?? mapGeoLocation.get();
    const additional =
        area?.additionalLocations ?? additionalMapGeoLocations.get();
    const mapGeoDatum = await Promise.all(
        [
            {
                location: base,
                added: true,
                base: true,
            },
            ...additional,
        ].map(async (location) => ({
            added: location.added,
            data: await determineGeoJSON(
                location.location.properties.osm_id.toString(),
                location.location.properties.osm_type,
                options,
            ),
        })),
    );

    let mapGeoData = turf.featureCollection([
        safeUnion(
            turf.featureCollection(
                mapGeoDatum
                    .filter((x) => x.added)
                    .flatMap((x) => x.data.features),
            ) as any,
        ),
    ]);

    const differences = mapGeoDatum.filter((x) => !x.added).map((x) => x.data);

    if (differences.length > 0) {
        mapGeoData = turf.featureCollection([
            turf.difference(
                turf.featureCollection([
                    mapGeoData.features[0],
                    ...differences.flatMap((x) => x.features),
                ]),
            )!,
        ]);
    }

    if (turf.coordAll(mapGeoData).length > 10000) {
        turf.simplify(mapGeoData, {
            tolerance: 0.0005,
            highQuality: true,
            mutate: true,
        });
    }

    return turf.combine(mapGeoData) as FeatureCollection<MultiPolygon>;
};
