/**
 * Are seekers inside my hiding zone? Worked out on the hider's phone only:
 * station, spot and result are never sent, logged or stored.
 */
import * as turf from "@turf/turf";
import { atom, onMount } from "nanostores";

import {
    hidingRadiusUnits,
} from "@/lib/context";
import { hider, type HiderState } from "@/lib/hider";
import { zoneRadius } from "@/lib/zoneRadius";

import { LOCATION_FRESH_MS, type Player, players } from "./gameRoom";
import { room } from "./roomSession";

/** A seeker who entered only counts as gone this much farther out. */
export const LEAVE_MARGIN_M = 50;

export interface Intruder {
    clientId: string;
    name: string;
    /** From the hider's station. */
    metres: number;
    /** Milliseconds since the location was measured. */
    age: number;
}

export function seekersInZone({
    players,
    station,
    radius,
    unit,
    now,
    inside = new Set(),
}: {
    players: Player[];
    station: HiderState["station"];
    radius: number;
    unit: turf.Units;
    /** Server milliseconds. */
    now: number;
    /** Ids of those who were inside before. */
    inside?: ReadonlySet<string>;
}): Intruder[] {
    if (!station || !(radius > 0)) return [];
    const zone = turf.convertLength(radius, unit, "meters");
    return players
        .flatMap(({ clientId, name, role, isMe, location }) => {
            if (isMe || role !== "seeker" || !location) return [];
            const age = Math.max(0, now - location.at);
            if (age >= LOCATION_FRESH_MS) return [];
            const metres = turf.distance(
                [station.lng, station.lat],
                [location.lng, location.lat],
                { units: "meters" },
            );
            const limit = inside.has(clientId) ? zone + LEAVE_MARGIN_M : zone;
            return metres <= limit
                ? [{ clientId, name: name || "A seeker", metres, age }]
                : [];
        })
        .sort((a, b) => a.metres - b.metres);
}

export const serverNow = () =>
    Date.now() + (room.get()?.state.clockOffset ?? 0);

/** Changes every few seconds while used, so that ages stay current. */
export const clockTick = atom(0);
onMount(clockTick, () => {
    const timer = setInterval(() => clockTick.set(clockTick.get() + 1), 10_000);
    return () => clearInterval(timer);
});

/** The seekers in my hiding zone; empty unless I am a hider in a room. */
export const endgame = atom<Intruder[]>([]);

onMount(endgame, () => {
    let stationId: string | undefined;
    const update = () => {
        const { enabled, station } = hider.get();
        const inside = new Set(
            station?.id === stationId
                ? endgame.get().map((s) => s.clientId)
                : [],
        );
        stationId = station?.id;
        const next =
            enabled && room.get()
                ? seekersInZone({
                      players: players.get(),
                      station,
                      radius: zoneRadius.get(),
                      unit: hidingRadiusUnits.get(),
                      now: serverNow(),
                      inside,
                  })
                : [];
        if (next.length || endgame.get().length) endgame.set(next);
    };
    const stops = [
        players,
        hider,
        zoneRadius,
        hidingRadiusUnits,
        room,
        clockTick,
    ].map((store) =>
        (store as { listen: (run: () => void) => () => void }).listen(update),
    );
    update();
    return () => stops.forEach((stop) => stop());
});
