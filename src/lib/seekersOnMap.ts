/** Puts the seekers of a live room on the map, for seekers and hiders. */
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
