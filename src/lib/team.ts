/**
 * Each side is one team, however many they are: who stands together shows as
 * one, and seekers who drift apart are told.
 */
import * as turf from "@turf/turf";

import { formatDistance } from "@/lib/edition";
import { LOCATION_FRESH_MS, type Player } from "@/lib/share/gameRoom";

/** Closer than this, seekers are shown as one. */
export const TEAM_M = 150;
/** So much farther away than it took to join, somebody has left. */
const LEAVE = 4 / 3;
/** From so many on they have one symbol instead of their faces. */
export const TEAM_SIZE = 3;
/** Farther than this from the others is split up; a long platform is not. */
export const SPLIT_M = 500;
/** For so long, so that a missed train door or bad GPS warns nobody. */
export const SPLIT_MS = 2 * 60_000;

interface At {
    lat: number;
    lng: number;
}

/** Metres between two places. */
export const metresApart = (a: At, b: At) =>
    turf.distance([a.lng, a.lat], [b.lng, b.lat], { units: "meters" });

/**
 * Those near each other, also through others between them. Two who `were`
 * together stay so a little longer, as a GPS jumps.
 */
export function together<T>(
    list: T[],
    at: (one: T) => At,
    within: number,
    were: (a: T, b: T) => boolean = () => false,
) {
    const isNear = (a: T, b: T) =>
        metresApart(at(a), at(b)) <= within * (were(a, b) ? LEAVE : 1);
    const groups: T[][] = [];
    for (const one of list) {
        const near = groups.filter((group) =>
            group.some((other) => isNear(one, other)),
        );
        const rest = groups.filter((group) => !near.includes(group));
        groups.splice(0, groups.length, ...rest, [...near.flat(), one]);
    }
    return groups;
}

/** "Ann", "Ann and Ben", "Ann, Ben and 5 more". */
export function teamText(names: string[], most = 3) {
    if (names.length < 2) return names[0] ?? "";
    if (names.length <= most) {
        return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
    }
    const shown = names.slice(0, most - 1);
    return `${shown.join(", ")} and ${names.length - shown.length} more`;
}

/** "All 7 seekers", "6 of 7 seekers"; empty where the names say more. */
export const teamHead = (count: number, total: number, side: string) =>
    count < TEAM_SIZE || total - count > 2
        ? ""
        : count >= total
          ? `All ${count} ${side}`
          : `${count} of ${total} ${side}`;

export interface Split {
    names: string[];
    /** To the nearest of them. */
    metres: number;
}

/**
 * Who is apart from this phone's group, or from the largest one if this phone
 * shares no location. Null while all with a current location are together.
 */
export function splitOff(players: Player[], now: number): Split | null {
    const known = players.filter(
        (p) =>
            p.role === "seeker" &&
            p.location &&
            now - p.location.at < LOCATION_FRESH_MS,
    );
    const groups = together(known, (p) => p.location!, SPLIT_M).sort(
        (a, b) => b.length - a.length,
    );
    if (groups.length < 2) return null;
    const mine = groups.find((g) => g.some((p) => p.isMe)) ?? groups[0];
    const others = groups.filter((g) => g !== mine).flat();
    return {
        names: others.map((p) => p.name || "A seeker"),
        metres: Math.min(
            ...others.flatMap((a) =>
                mine.map((b) => metresApart(a.location!, b.location!)),
            ),
        ),
    };
}

/** "Ben and Cleo are 1.2 km away". */
export const splitText = ({ names, metres }: Split) =>
    `${teamText(names)} ${names.length > 1 ? "are" : "is"} ${formatDistance(
        metres < 1000
            ? { value: Math.round(metres), unit: "meters" }
            : { value: metres / 1000, unit: "kilometers" },
    )} away`;
