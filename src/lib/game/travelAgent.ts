/**
 * Curse of the Mediocre Travel Agent. For the hiders: which places are allowed
 * and which waste most of the seekers' time; worked out on this phone, and only
 * the chosen place is sent. For the seekers: whether they are there.
 */
import * as turf from "@turf/turf";

import { edition, type GameSize } from "@/lib/edition";
import type { Player } from "@/lib/share/gameRoom";
import { LOCATION_FRESH_MS } from "@/lib/share/gameRoom";
import type { StationPlace } from "@/maps/api";
import { CacheType, fetchOverpass, findTentacleLocations } from "@/maps/api";
import type { APILocations } from "@/maps/schema";

import { metres, type Spot } from "./cursePlace";
import type { Curse, Place } from "./model";
import { MINUTE } from "./rules";

const STAY = { small: 5, medium: 5, large: 10 };
export const stayMinutes = (size: GameSize) => STAY[size];

/** How far from the seekers the place may be, in metres. */
export const travelRange = (size: GameSize) => {
    const far = size === "large";
    if (edition.get() === "imperial") return far ? 804 : 402;
    return far ? 1000 : 500;
};

/** A place can be a small area, and GPS is off by a bit. */
export const THERE_M = 100;

/* For the hiders */

/** Closer together than this they count as one group. */
export const TOGETHER_M = 200;

/**
 * Where the seekers are: always the same phone while its location is fresh, or
 * the one chosen, so that nothing jumps between two groups. If all are old, the
 * one heard of last.
 */
export const seekersAt = (list: Player[], now: number, wanted?: string) => {
    const known = list.filter((p) => p.role === "seeker" && p.location);
    const fresh = known
        .filter((p) => now - p.location!.at < LOCATION_FRESH_MS)
        .sort((a, b) => (a.clientId < b.clientId ? -1 : 1));
    const last =
        fresh.find((p) => p.clientId === wanted) ??
        fresh[0] ??
        known.sort((a, b) => b.location!.at - a.location!.at)[0];
    return last
        ? {
              clientId: last.clientId,
              name: last.name || "Seeker",
              lat: last.location!.lat,
              lng: last.location!.lng,
              old: now - last.location!.at >= LOCATION_FRESH_MS,
              age: now - last.location!.at,
          }
        : null;
};

/** One seeker of each group, if they are apart; otherwise nobody. */
export const seekerGroups = (list: Player[], now: number): Player[] => {
    const groups: Player[] = [];
    for (const p of [...list].sort((a, b) =>
        a.clientId < b.clientId ? -1 : 1,
    )) {
        if (
            p.role === "seeker" &&
            p.location &&
            now - p.location.at < LOCATION_FRESH_MS &&
            groups.every((g) => metres(g.location!, p.location!) > TOGETHER_M)
        ) {
            groups.push(p);
        }
    }
    return groups.length > 1 ? groups : [];
};

export interface Trip extends Place {
    /** "Museum", or nothing for a tapped point. */
    kind?: string;
    /** From the seekers. */
    away: number;
    /** By how much farther from the hiders than the seekers are now. */
    detour: number;
    /** To the nearest station; null when none is known. */
    toStation: number | null;
    /**
     * How many stations still fit once the seekers know the place: it is always
     * farther from the hiders than they are, which gives a side away.
     */
    left: number;
    /** Why it is not allowed; null when it is. */
    problem: string | null;
}

/**
 * How far a point is past the line halfway between seekers and place, on the
 * side of the place. The hiders are never there.
 */
const pastMiddle = (at: Spot, seekers: Spot, place: Spot) => {
    const apart = metres(seekers, place);
    if (!apart) return -Infinity;
    return (metres(at, seekers) ** 2 - metres(at, place) ** 2) / (2 * apart);
};

/** Stations whose zone reaches the side on which the hiders must be. */
export const stationsLeft = (
    stations: Spot[],
    seekers: Spot,
    place: Spot,
    radius: number,
) => stations.filter((s) => pastMiddle(s, seekers, place) < radius).length;

/** What the seekers can rule out by the place, as far as the map goes. */
export const ruledOutBy = (seekers: Spot, place: Spot) => {
    // Flat, as over such a distance a line on the globe bends by kilometres
    const wide = Math.cos((seekers.lat * Math.PI) / 180);
    const x = (place.lng - seekers.lng) * wide;
    const y = place.lat - seekers.lat;
    const long = Math.hypot(x, y) || 1;
    /** Degrees of latitude along and across the way, from halfway. */
    const at = (along: number, across: number) => [
        (seekers.lng + place.lng) / 2 + (along * x - across * y) / long / wide,
        (seekers.lat + place.lat) / 2 + (along * y + across * x) / long,
    ];
    // Drawn from end to end the map would bend it: exact near the middle
    const across = [
        -1.5, -0.5, -0.15, -0.05, -0.01, 0, 0.01, 0.05, 0.15, 0.5, 1.5,
    ];
    const line = across.map((side) => at(0, side));
    return turf.polygon([[...line, at(1.5, 1.5), at(1.5, -1.5), line[0]]]);
};

export const judgeTrip = (
    place: Place & { kind?: string },
    {
        me,
        seekers,
        range,
        stations = [],
        possible = stations,
        radius = 500,
    }: {
        me: Spot;
        seekers: Spot;
        range: number;
        stations?: Spot[];
        /** Those the answers so far have left. */
        possible?: Spot[];
        /** Of the hiding zone, in metres. */
        radius?: number;
    },
): Trip => {
    const away = metres(seekers, place);
    const detour = metres(me, place) - metres(me, seekers);
    return {
        ...place,
        away,
        detour,
        left: stationsLeft(possible, seekers, place, radius),
        toStation: stations.length
            ? Math.min(...stations.map((s) => metres(s, place)))
            : null,
        problem:
            away > range
                ? "Too far from the seekers"
                : detour <= 0
                  ? "Not farther from you than they are"
                  : null,
    };
};

/**
 * Allowed ones first. On top those which give least away, then those which
 * cost the seekers most.
 */
export const rankTrips = (trips: Trip[]) => {
    const most = Math.max(1, ...trips.map((t) => t.left));
    const worth = (t: Trip) =>
        (t.left / most) * 2000 + t.away + t.detour + (t.toStation ?? 0) / 2;
    return [...trips].sort(
        (a, b) =>
            Number(!!a.problem) - Number(!!b.problem) || worth(b) - worth(a),
    );
};

/** Tags of places anybody may enter, and what to call them. */
const PUBLIC: [key: string, values: string[]][] = [
    ["leisure", ["park", "garden", "playground", "nature_reserve"]],
    ["tourism", ["museum", "gallery", "attraction", "viewpoint", "artwork"]],
    ["amenity", ["library", "cafe", "fountain", "marketplace", "townhall"]],
    ["historic", ["castle", "monument", "memorial", "ruins", "fort"]],
    ["shop", ["supermarket", "mall", "bakery", "books"]],
    ["amenity", ["restaurant", "fast_food", "place_of_worship", "cinema"]],
];
const PREPARED: APILocations[] = ["park", "museum", "library", "cinema"];

const nameOfKind = (value: string) => {
    const words = value.replace(/_/g, " ");
    return words[0].toUpperCase() + words.slice(1);
};

const query = ({ lat, lng }: Spot, range: number) =>
    `[out:json][timeout:15];(${PUBLIC.map(
        ([key, values]) =>
            `nwr["name"]["${key}"~"^(${values.join("|")})$"]["access"!~"^(private|no)$"](around:${range},${lat.toFixed(4)},${lng.toFixed(4)});`,
    ).join("")});out center tags 120;`;

/** From the map server; when that fails, what "Prepare area" has kept. */
export const findPublicPlaces = async (
    around: Spot,
    range: number,
    signal?: AbortSignal,
): Promise<(Place & { kind: string })[]> => {
    try {
        const data = await fetchOverpass(
            query(around, range),
            CacheType.CACHE,
            { signal, priority: "core" },
        );
        const seen = new Set<string>();
        return (data.elements as any[]).flatMap((e) => {
            const tags = e.tags ?? {};
            const [key] = PUBLIC.find(([k, v]) => v.includes(tags[k])) ?? [];
            const lat = e.center?.lat ?? e.lat;
            const lng = e.center?.lon ?? e.lon;
            const name = tags["name:en"] ?? tags.name;
            if (!key || !name || typeof lat !== "number") return [];
            if (seen.has(name)) return [];
            seen.add(name);
            return [{ lat, lng, name, kind: nameOfKind(tags[key]) }];
        });
    } catch (error) {
        signal?.throwIfAborted();
        const found = await Promise.allSettled(
            PREPARED.map((locationType) =>
                findTentacleLocations(
                    {
                        ...around,
                        radius: range / 1000,
                        unit: "kilometers",
                        locationType,
                    } as Parameters<typeof findTentacleLocations>[0],
                    undefined,
                    { signal, cachedOnly: true },
                ).then((places) =>
                    places.features.map((p) => ({
                        lat: p.geometry.coordinates[1],
                        lng: p.geometry.coordinates[0],
                        name: p.properties.name,
                        kind: nameOfKind(locationType),
                    })),
                ),
            ),
        );
        const places = found.flatMap((r) =>
            r.status === "fulfilled" ? r.value : [],
        );
        if (places.length) return places;
        throw error;
    }
};

export const spotsOf = (stations: StationPlace[] | null): Spot[] =>
    (stations ?? []).map((s) => {
        const [lng, lat] = turf.getCoord(s);
        return { lat, lng };
    });

/* For the seekers */

/** How far the place is; null without a position. */
export const wayToPlace = (curse: Curse, at: Spot | null) =>
    curse.place && at ? metres(curse.place, at) : null;

/** What a clock of a curse shows, the same on every phone. */
export const watchTime = (
    tools: Curse["tools"],
    now: number,
    /** Time which does not count, such as pauses, since then. */
    paused: (from: number) => number = () => 0,
) => {
    const since = Number(tools?.since ?? 0);
    const spent = Number(tools?.spent ?? 0);
    const running = since > 0;
    return {
        running,
        ms: running ? spent + Math.max(0, now - since - paused(since)) : spent,
    };
};

export const stayMs = (size: GameSize) => STAY[size] * MINUTE;
