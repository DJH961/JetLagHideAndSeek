/**
 * Time traps: a card the hiders leave on a station. The seekers are told which
 * one. Once they visit or pass through it, what it has grown to by then is
 * added to the hiding time, and it is gone. Records `q:trap-<id>`.
 */
import * as turf from "@turf/turf";
import { computed } from "nanostores";

import type { GameSize } from "@/lib/edition";
import { LOCATION_FRESH_MS, type Player } from "@/lib/share/gameRoom";

import {
    gameClock,
    gameNow,
    houseRules,
    records,
    sizeNow,
    writeRecords,
} from "./ledger";
import { type GameClock, overlap, type Penalty, type Trap } from "./model";
import { MINUTE } from "./rules";

/** It starts at nothing and gains so much per full step, without a limit. */
export const TRAP_GROWTH: Record<
    GameSize,
    { growMinutes: number; growEvery: number }
> = {
    small: { growMinutes: 4, growEvery: 15 },
    medium: { growMinutes: 6, growEvery: 30 },
    large: { growMinutes: 10, growEvery: 60 },
};

/** How close a shared location counts as passing through. */
export const TRAP_METERS = 150;
/** An older location says nothing about passing through now. */
const SEEN_MS = Math.min(2 * MINUTE, LOCATION_FRESH_MS);

export const traps = computed(records, (all) =>
    Object.keys(all)
        .filter((key) => key.startsWith("q:trap-"))
        .map((key) => all[key] as Trap)
        .sort((a, b) => a.at - b.at),
);

const find = (id: string) => records.get()[`q:trap-${id}`] as Trap | undefined;

/** What it is worth, and when and to what it grows next. */
export const trapWorth = (
    trap: Trap,
    now: number,
    clock: GameClock | null = gameClock.get(),
) => {
    const stop = Math.min(trap.sprungAt ?? now, clock?.foundAt ?? now);
    // Stands still while the game is paused
    const ran = Math.max(
        0,
        stop - trap.at - overlap(clock?.pauses ?? [], trap.at, stop),
    );
    const step = trap.growEvery * MINUTE;
    const value = (steps: number) =>
        Math.min(
            trap.maxMinutes ?? Infinity,
            trap.minutes + steps * trap.growMinutes,
        );
    const steps = Math.floor(ran / step);
    return {
        minutes: value(steps),
        next: value(steps + 1),
        nextIn: step - (ran % step),
    };
};

export const layTrap = (station: Trap["station"]) => {
    const at = Math.round(gameNow());
    const id = `${at.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const { id: stationId, name, lat, lng } = station;
    writeRecords(
        {
            [`q:trap-${id}`]: {
                id,
                station: { id: stationId, name, lat, lng },
                at,
                minutes: 0,
                ...TRAP_GROWTH[sizeNow.get()],
            } satisfies Trap,
        },
        { soon: true },
    );
    return id;
};

/** One entry per trap, however many phones report it. */
const penaltyKey = (id: string) => `q:penalty-trap-${id}`;

export const springTrap = (id: string) => {
    const trap = find(id);
    if (!trap || trap.sprungAt !== undefined) return;
    if (gameClock.get()?.foundAt != null) return;
    const at = Math.round(gameNow());
    const gained = trapWorth(trap, at).minutes;
    if (gained <= 0) {
        // With cards in the app it stays known that the card was used up
        if (!houseRules.get().appCards) return removeTrap(id);
        const used = { ...trap, sprungAt: at, gained: 0 };
        writeRecords({ [`q:trap-${id}`]: used }, { soon: true });
        return;
    }
    writeRecords(
        {
            [`q:trap-${id}`]: { ...trap, sprungAt: at, gained },
            [penaltyKey(id)]: {
                id: `trap-${id}`,
                minutes: -gained,
                reason: `Time trap at ${trap.station.name}`,
                at,
                seekersAgree: true,
                hidersAgree: true,
            } satisfies Penalty,
        },
        { soon: true },
    );
};

/** It did not happen: the trap lies again, and its time is taken off. */
export const undoTrap = (id: string) => {
    const trap = find(id);
    if (!trap) return;
    const lying = { ...trap };
    delete lying.sprungAt;
    delete lying.gained;
    writeRecords(
        { [`q:trap-${id}`]: lying, [penaltyKey(id)]: null },
        { soon: true },
    );
};

export const removeTrap = (id: string) =>
    writeRecords(
        { [`q:trap-${id}`]: null, [penaltyKey(id)]: null },
        { soon: true },
    );

/** Lying traps a seeker is at right now, going by what they share. */
export const trapsNear = (list: Trap[], who: Player[], now: number) =>
    list.filter(
        (trap) =>
            trap.sprungAt === undefined &&
            who.some(
                ({ role, location }) =>
                    role === "seeker" &&
                    !!location &&
                    now - location.at < SEEN_MS &&
                    location.accuracy <= TRAP_METERS &&
                    turf.distance(
                        [location.lng, location.lat],
                        [trap.station.lng, trap.station.lat],
                        { units: "meters" },
                    ) <= TRAP_METERS,
            ),
    );
