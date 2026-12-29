/** Puts the seekers of a live room on the map, for seekers and hiders. */
import * as turf from "@turf/turf";

import type { HiderState } from "@/lib/hider";
import { mapOverlays, type OverlayPoint } from "@/lib/mapOverlays";
import { clockTick, serverNow } from "@/lib/share/endgame";
import { LOCATION_FRESH_MS, type Player, players } from "@/lib/share/gameRoom";

export type SeekerPoint = OverlayPoint & {
    kind: "seeker";
    initials: string;
    /** Too old to say where they are now. */
    stale: boolean;
};

const initialsOf = (name: string) =>
    name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((word) => [...word][0] ?? "")
        .join("")
        .toUpperCase() || "?";

export const seekerPoints = (list: Player[], now: number): SeekerPoint[] =>
    list.flatMap(({ clientId, name, role, isMe, location }) => {
        if (isMe || role !== "seeker" || !location) return [];
        const age = now - location.at;
        const minutes = Math.floor(age / 60_000);
        const who = name || "Seeker";
        return [
            {
                type: "point",
                kind: "seeker",
                id: clientId,
                lat: location.lat,
                lng: location.lng,
                label: minutes >= 1 ? `${who}, ${minutes} min ago` : who,
                initials: initialsOf(who),
                stale: age >= LOCATION_FRESH_MS,
            },
        ];
    });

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

/** Returns the function which stops it again. */
export const startSeekersOnMap = () => {
    const update = () => {
        const points = seekerPoints(players.get(), serverNow());
        if (points.length || mapOverlays.get().seekers) {
            mapOverlays.setKey("seekers", points.length ? points : undefined);
        }
    };
    const stops = [players.listen(update), clockTick.listen(update)];
    update();
    return () => {
        stops.forEach((stop) => stop());
        mapOverlays.setKey("seekers", undefined);
    };
};
