/** Puts the seekers of a live room on the map, for seekers and hiders. */
import * as turf from "@turf/turf";

import { leafletMapContext } from "@/lib/context";
import type { HiderState } from "@/lib/hider";
import { mapOverlays, type OverlayPoint } from "@/lib/mapOverlays";
import { clockTick, endgame, serverNow } from "@/lib/share/endgame";
import { LOCATION_FRESH_MS, type Player, players } from "@/lib/share/gameRoom";
import { metresApart, TEAM_M, teamText, together } from "@/lib/team";

export type SeekerPoint = OverlayPoint & {
    kind: "seeker";
    initials: string;
    /** Too old to say where they are now. */
    stale: boolean;
    /** Another marker right here has the label. */
    quiet?: boolean;
};

export const initialsOf = (name: string) =>
    name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((word) => [...word][0] ?? "")
        .join("")
        .toUpperCase() || "?";

/** Metres which `pixels` stand for in the middle of the map. */
const metresOnMap = (pixels: number) => {
    const map = leafletMapContext.get();
    if (!map) return 0;
    const { lat } = map.getCenter();
    const world = 256 * 2 ** map.getZoom();
    return (pixels * 40_075_017 * Math.cos((lat * Math.PI) / 180)) / world;
};

/** Markers closer than this would cover each other. */
const MARKER_PX = 40;

/**
 * One marker for all who stand together, with their number. `within` is how
 * near that is; those in the hiders' zone are never mixed with others. Markers
 * closer than `cover` would hide each other: old ones join the current ones
 * there, and only one of two keeps its label.
 */
export const seekerPoints = (
    list: Player[],
    now: number,
    { within = TEAM_M, cover = 0, inside = new Set<string>() } = {},
): SeekerPoint[] => {
    const known = list.filter(
        (p) => !p.isMe && p.role === "seeker" && p.location,
    );
    const isOld = (p: Player) => now - p.location!.at >= LOCATION_FRESH_MS;
    const kinds = [
        known.filter((p) => !isOld(p) && inside.has(p.clientId)),
        known.filter((p) => !isOld(p) && !inside.has(p.clientId)),
        known.filter(isOld),
    ];
    /** Who stands for a group: always the same one, so that it does not jump. */
    const first = (group: Player[]) => {
        const last = Math.max(...group.map((p) => p.location!.at));
        return group
            .filter((p) => last - p.location!.at < 60_000)
            .reduce((a, b) => (a.clientId < b.clientId ? a : b));
    };
    const [zone, others, gone] = kinds.map((kind) =>
        together(kind, (p) => p.location!, within),
    );
    const current = [...zone, ...others];
    const near = (a: SeekerPoint | Player["location"], b: typeof a) =>
        !!cover && metresApart(a!, b!) <= cover;
    const places = current.map((group) => first(group).location);
    const apart = gone.filter((group) => {
        const at = places.findIndex((p) => near(p, first(group).location));
        if (at < 0) return true;
        current[at] = [...current[at], ...group];
        return false;
    });
    return [...current, ...apart]
        .map((group): SeekerPoint => {
            const sorted = [...group].sort((a, b) =>
                a.clientId < b.clientId ? -1 : 1,
            );
            const { clientId, location } = first(group);
            // A phone in a pocket does not make the others old
            const last = Math.max(...sorted.map((p) => p.location!.at));
            const names = sorted.map((p) => p.name || "Seeker");
            const age = now - last;
            const minutes = Math.floor(age / 60_000);
            const who =
                names.length > 2 ? `${names.length} seekers` : teamText(names);
            return {
                type: "point",
                kind: "seeker",
                id: clientId,
                lat: location!.lat,
                lng: location!.lng,
                label: minutes >= 1 ? `${who}, ${minutes} min ago` : who,
                initials:
                    names.length > 1 ? `${names.length}` : initialsOf(names[0]),
                stale: sorted.every(isOld),
            };
        })
        .map((point, i, all) =>
            all.slice(0, i).some((other) => near(other, point))
                ? { ...point, quiet: true }
                : point,
        );
};

export interface SeekerDistance {
    clientId: string;
    name: string;
    /** Null when they share no location. */
    metres: number | null;
    /** What they share, as on the map. */
    place: { lat: number; lng: number } | null;
    /** Milliseconds since it was measured. */
    age: number;
    /** Too old to say where they are now. */
    stale: boolean;
}

/** How far each seeker is from the hider; only for the hider's own screen. */
export const seekerDistances = (
    list: Player[],
    { spot, station }: Pick<HiderState, "spot" | "station">,
    now: number,
): { from: "spot" | "station"; seekers: SeekerDistance[] } | null => {
    const at = spot ?? station;
    if (!at) return null;
    const seekers = list
        .filter((x) => x.role === "seeker" && !x.isMe)
        .map(({ clientId, name, location }) => {
            const age = location ? Math.max(0, now - location.at) : 0;
            return {
                clientId,
                name: name || "Seeker",
                metres: location
                    ? turf.distance(
                          [at.lng, at.lat],
                          [location.lng, location.lat],
                          { units: "meters" },
                      )
                    : null,
                place: location
                    ? { lat: location.lat, lng: location.lng }
                    : null,
                age,
                stale: age >= LOCATION_FRESH_MS,
            };
        })
        .sort((a, b) => (a.metres ?? Infinity) - (b.metres ?? Infinity) || 0);
    return { from: spot ? "spot" : "station", seekers };
};

export interface SeekerGroup {
    seekers: SeekerDistance[];
    /** The nearest of them. */
    metres: number | null;
    place: SeekerDistance["place"];
    /** Of the newest location. */
    age: number;
    stale: boolean;
    inZone: boolean;
}

/**
 * The seekers of `seekerDistances`, those who are together as one: within
 * `TEAM_M` and on the same side of the zone's border. Nearest first, then old
 * locations, then those who share none.
 */
export const seekerTeams = (
    seekers: SeekerDistance[],
    inside: ReadonlySet<string> = new Set(),
): SeekerGroup[] => {
    const isIn = (s: SeekerDistance) => !s.stale && inside.has(s.clientId);
    const fresh = seekers.filter((s) => s.place && !s.stale);
    const kinds = [
        fresh.filter(isIn),
        fresh.filter((s) => !isIn(s)),
        seekers.filter((s) => s.place && s.stale),
    ].map((kind) => together(kind, (s) => s.place!, TEAM_M));
    const none = seekers.filter((s) => !s.place);
    const near = (a: SeekerDistance, b: SeekerDistance) =>
        (a.metres ?? Infinity) - (b.metres ?? Infinity) || 0;
    const groups = kinds.map((kind) =>
        kind
            .map((group) => [...group].sort(near))
            .sort((a, b) => near(a[0], b[0])),
    );
    return [...groups.flat(), ...(none.length ? [none] : [])].map((group) => ({
        seekers: group,
        metres: group[0].metres,
        place: group[0].place,
        age: Math.min(...group.map((s) => s.age)),
        stale: group[0].stale,
        inZone: isIn(group[0]),
    }));
};

/** Returns the function which stops it again. */
export const startSeekersOnMap = () => {
    const update = () => {
        const cover = metresOnMap(MARKER_PX);
        const points = seekerPoints(players.get(), serverNow(), {
            within: Math.max(TEAM_M, cover),
            cover,
            inside: new Set(endgame.get().map((s) => s.clientId)),
        });
        if (points.length || mapOverlays.get().seekers) {
            mapOverlays.setKey("seekers", points.length ? points : undefined);
        }
    };
    let map: ReturnType<typeof leafletMapContext.get> = null;
    const follow = () => {
        map?.off("zoomend", update);
        map = leafletMapContext.get();
        map?.on("zoomend", update);
        update();
    };
    const stops = [
        players.listen(update),
        clockTick.listen(update),
        endgame.listen(update),
        leafletMapContext.listen(follow),
        () => map?.off("zoomend", update),
    ];
    follow();
    return () => {
        stops.forEach((stop) => stop());
        mapOverlays.setKey("seekers", undefined);
    };
};
