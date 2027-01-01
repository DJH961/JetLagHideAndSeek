/** Puts the seekers of a live room on the map, for seekers and hiders. */
import * as turf from "@turf/turf";

import { leafletMapContext } from "@/lib/context";
import type { HiderState } from "@/lib/hider";
import { mapOverlays, type OverlayPoint } from "@/lib/mapOverlays";
import { clockTick, endgame, serverNow } from "@/lib/share/endgame";
import { LOCATION_FRESH_MS, type Player, players } from "@/lib/share/gameRoom";
import { TEAM_M, TEAM_SIZE, teamHead, teamText, together } from "@/lib/team";

export type SeekerPoint = OverlayPoint & {
    kind: "seeker";
    player: NonNullable<OverlayPoint["player"]>;
};

/** Metres which `pixels` stand for in the middle of the map. */
export const metresOnMap = (pixels: number) => {
    const map = leafletMapContext.get();
    if (!map) return 0;
    const { lat } = map.getCenter();
    const world = 256 * 2 ** map.getZoom();
    return (pixels * 40_075_017 * Math.cos((lat * Math.PI) / 180)) / world;
};

/** Markers closer than this would cover each other. */
export const MARKER_PX = 40;

/** Runs `update` now and after every zoom. Returns what stops it. */
export const onZoom = (update: () => void) => {
    let map: ReturnType<typeof leafletMapContext.get> = null;
    const stop = leafletMapContext.subscribe((next) => {
        map?.off("zoomend", update);
        map = next as typeof map;
        map?.on("zoomend", update);
        update();
    });
    return () => {
        stop();
        map?.off("zoomend", update);
    };
};

/** A point of the map, and what it takes to keep it there. */
export type TeamPoint = SeekerPoint & {
    members: string[];
    /** Whose place it is. */
    leader: string;
};

/**
 * One marker for all who stand together. `within` is how near that is; those in
 * the hiders' zone are never mixed with others. Markers closer than `cover`
 * would hide each other: old ones join the current ones there. `before` is what
 * was on the map, so that a jumping GPS changes as little as possible.
 */
export const seekerPoints = (
    list: Player[],
    now: number,
    {
        within = TEAM_M,
        cover = 0,
        inside = new Set<string>(),
        before = [] as TeamPoint[],
    } = {},
): TeamPoint[] => {
    const all = list.filter((p) => p.role === "seeker");
    const known = all.filter((p) => p.location);
    const isOld = (p: Player) => now - p.location!.at >= LOCATION_FRESH_MS;
    const kinds = [
        known.filter((p) => !isOld(p) && inside.has(p.clientId)),
        known.filter((p) => !isOld(p) && !inside.has(p.clientId)),
        known.filter(isOld),
    ];
    const were = (a: Player, b: Player) =>
        before.some(
            ({ members }) =>
                members.includes(a.clientId) && members.includes(b.clientId),
        );
    const largest = [...before].sort(
        (a, b) => b.members.length - a.members.length,
    );
    /** Who stands for a group: the same one as long as their place is good. */
    const first = (group: Player[]) => {
        // I have a mark of my own
        const others = group.filter((p) => !p.isMe);
        const from = others.length ? others : group;
        const last = Math.max(...from.map((p) => p.location!.at));
        const isLate = (p: Player, ms: number) => last - p.location!.at >= ms;
        return (
            largest
                .map(({ leader }) => from.find((p) => p.clientId === leader))
                .find((p) => p && !isLate(p, 120_000)) ??
            from
                .filter((p) => !isLate(p, 60_000))
                .reduce((a, b) => (a.clientId < b.clientId ? a : b))
        );
    };
    const [zone, others, gone] = kinds.map((kind) =>
        together(kind, (p) => p.location!, within, were),
    );
    // I alone am no marker, also not for old ones
    const current = [...zone, ...others].filter((group) =>
        group.some((p) => !p.isMe),
    );
    const leaders = current.map(first);
    const apart = gone.filter((group) => {
        const old = first(group);
        const at = leaders.findIndex(
            (p) =>
                !!cover &&
                together([p, old], (x) => x.location!, cover, were).length < 2,
        );
        if (at < 0) return true;
        current[at] = [...current[at], ...group];
        return false;
    });

    const points = [...current, ...apart]
        .filter((group) => group.some((p) => !p.isMe))
        .map((group): TeamPoint => {
            const fresh = group.filter((p) => !isOld(p));
            // Who was there long ago does not count, unless nobody else is
            const there = fresh.length ? fresh : group;
            const late = fresh.length ? group.filter(isOld) : [];
            const isTeam = there.length >= TEAM_SIZE;
            // Beside one or two others my own mark is enough
            const sort = (some: Player[], withMe: boolean) =>
                some
                    .filter((p) => withMe || !p.isMe)
                    .sort(
                        (a, b) =>
                            +a.isMe - +b.isMe ||
                            (a.clientId < b.clientId ? -1 : 1),
                    );
            const shown = sort(there, isTeam);
            const gone = sort(late, false);
            const text = (some: Player[]) => {
                const names = some.map((p) =>
                    p.isMe ? "you" : p.name || "Seeker",
                );
                const last = Math.max(...some.map((p) => p.location!.at));
                const minutes = Math.floor((now - last) / 60_000);
                const who = teamText(names, names.length);
                return minutes >= 1 ? `${who}, ${minutes} min ago` : who;
            };
            const leader = first(there);
            return {
                type: "point",
                kind: "seeker",
                id: leader.clientId,
                lat: leader.location!.lat,
                lng: leader.location!.lng,
                label: [
                    isTeam && teamHead(shown.length, all.length, "seekers"),
                    shown.length && text(shown),
                    gone.length && text(gone),
                ]
                    .filter(Boolean)
                    .join("\n"),
                player: {
                    // Two share a pin, also if one was there before
                    names: (shown.length > 1
                        ? shown
                        : [...shown, ...gone].slice(0, 2)
                    ).map((p) => p.name || "Seeker"),
                    stale: !shown.some((p) => !isOld(p)),
                    all:
                        isTeam && !!fresh.length && fresh.length === all.length,
                },
                members: group.map((p) => p.clientId),
                leader: leader.clientId,
            };
        });

    // The marker of a group stays the same one with another leader
    const taken = new Set<string>();
    const common = (a: TeamPoint, b: TeamPoint) =>
        a.members.filter((id) => b.members.includes(id)).length;
    for (const point of [...points].sort(
        (a, b) => b.members.length - a.members.length,
    )) {
        const old = before
            .filter((one) => !taken.has(one.id) && common(one, point))
            .sort((a, b) => common(b, point) - common(a, point))[0];
        point.id = old?.id ?? point.leader;
        while (taken.has(point.id)) point.id += "+";
        taken.add(point.id);
    }
    return points;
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
    let points: TeamPoint[] = [];
    const update = () => {
        const cover = metresOnMap(MARKER_PX);
        points = seekerPoints(players.get(), serverNow(), {
            before: points,
            within: Math.max(TEAM_M, cover),
            cover,
            inside: new Set(endgame.get().map((s) => s.clientId)),
        });
        if (points.length || mapOverlays.get().seekers) {
            mapOverlays.setKey("seekers", points.length ? points : undefined);
        }
    };
    const stops = [
        players.listen(update),
        clockTick.listen(update),
        endgame.listen(update),
        onZoom(update),
    ];
    return () => {
        stops.forEach((stop) => stop());
        mapOverlays.setKey("seekers", undefined);
    };
};
