/**
 * Where the seekers were when the hiding time began and when a rest began, so
 * that they go on from there, also on another day. Only what is shared with
 * the room anyway is kept: hiders never share, so nothing of them is here.
 */
import { persistentAtom } from "@nanostores/persistent";
import { computed } from "nanostores";

import { mapOverlays } from "@/lib/mapOverlays";
import { LOCATION_FRESH_MS, type Player, players } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { teamText, together } from "@/lib/team";

import {
    asks,
    gameClock,
    gameNow,
    records,
    second,
    writeRecords,
} from "./ledger";
import {
    type GameClock,
    isBeforeRound,
    pauseAt,
    phaseOf,
    seekingFrom,
} from "./model";
import { timeText } from "./rests";

/** Record `q:place-<moment>_<clientId>`. */
export interface SavedPlace {
    /** When the hiding time or the rest began. */
    moment: number;
    clientId: string;
    name: string;
    lat: number;
    lng: number;
    /** When the phone measured it. */
    at: number;
    /** Set by hand, so it stays. */
    byHand?: true;
}

type Seen = Pick<SavedPlace, "clientId" | "name" | "lat" | "lng" | "at">;

/** Within this of a saved place counts as being there: not down the street. */
export const NEAR_M = 40;
/** With a location less exact than this nobody can tell. */
const EXACT_M = 50;
/** One less exact than this is no place to come back to. */
const ROUGH_M = 100;
const MINUTE = 60_000;
/** Phones measure at least once a minute; older ones may have walked on. */
const CURRENT_MS = 2 * MINUTE;
/** Measured this long after the moment it still counts as then. */
const GRACE_MS = MINUTE;
/** At the start, one from longer ago is from somewhere else. */
const START_MS = 15 * MINUTE;
/** Others save it for a phone which did not do so itself by then. */
const OTHERS_MS = 30_000;
/** Going back after a rest is asked for this long. */
const BACK_MS = 2 * 60 * MINUTE;
const KEEP = 20;

/** The last ways, as a phone in a pocket saves only once it wakes up. */
const trail = persistentAtom<{ room: string; seen: Seen[] }>(
    "seekerTrail",
    { room: "", seen: [] },
    { encode: JSON.stringify, decode: JSON.parse },
);

/** Adds what the players share, about one place a minute for each. */
export const follow = (seen: Seen[], list: Player[]): Seen[] => {
    let next = seen;
    for (const { clientId, name, role, location } of list) {
        if (role !== "seeker" || !location) continue;
        if (location.accuracy > ROUGH_M) continue;
        const own = next.filter((s) => s.clientId === clientId);
        const last = own[own.length - 1];
        if (last && location.at <= last.at) continue;
        const before = own[own.length - 2];
        const drop = new Set<Seen>(own.slice(0, -KEEP));
        if (before && last.at - before.at < MINUTE) drop.add(last);
        next = [
            ...next.filter((s) => !drop.has(s)),
            {
                clientId,
                name,
                lat: location.lat,
                lng: location.lng,
                at: location.at,
            },
        ];
    }
    return next;
};

/** How long before or after the moment it was measured. */
const off = ({ at }: { at: number }, moment: number) => Math.abs(at - moment);

/** Where a seeker was nearest to the moment, before they walked on. */
export const placeAt = (
    seen: Seen[],
    clientId: string,
    moment: number,
    start: boolean,
) =>
    seen
        .filter(
            (s) =>
                s.clientId === clientId &&
                s.at <= moment + GRACE_MS &&
                (!start || s.at >= moment - START_MS),
        )
        .sort((a, b) => off(a, moment) - off(b, moment))[0];

export interface Moment {
    at: number;
    what: "start" | "rest";
    /** When a rest ended; null while it lasts. */
    until: number | null;
}

/** The start of the round and the last rest or pause, the newest last. */
export const momentsOf = (clock: GameClock | null, now: number): Moment[] => {
    if (!clock || clock.foundAt !== null) return [];
    const begun = clock.pauses.filter((p) => p.from <= now);
    const last = begun.sort((a, b) => a.from - b.from)[begun.length - 1];
    return [
        { at: clock.hidingFrom, what: "start", until: null },
        ...(last
            ? [
                  {
                      at: Math.round(last.id ?? last.from),
                      what: "rest" as const,
                      until:
                          last.to !== null && last.to <= now ? last.to : null,
                  },
              ]
            : []),
    ];
};

const keyOf = (moment: number, clientId: string) =>
    `q:place-${Math.round(moment)}_${clientId}`;

/** All saved places of this round. */
export const savedPlaces = computed(records, (all) =>
    Object.entries(all).flatMap(([key, value]) =>
        key.startsWith("q:place-") && value ? [value as SavedPlace] : [],
    ),
);

const save = () => {
    const session = room.get();
    const list = players.get();
    const now = gameNow();
    if (!session) return;
    const old = trail.get();
    const known = old.room === session.id ? old.seen : [];
    const seen = follow(known, list);
    if (seen !== known || old.room !== session.id) {
        trail.set({ room: session.id, seen });
    }
    const changes: Record<string, SavedPlace> = {};
    for (const { at: moment, what } of momentsOf(gameClock.get(), now)) {
        for (const { clientId, isMe, role } of list) {
            if (role !== "seeker" || (!isMe && now < moment + OTHERS_MS)) {
                continue;
            }
            const key = keyOf(moment, clientId);
            const saved = records.get()[key] as SavedPlace | undefined;
            const place = placeAt(seen, clientId, moment, what === "start");
            if (!place || saved?.byHand) continue;
            // Better only by a good deal: phones must not take turns
            if (
                saved &&
                (!isMe || off(place, moment) >= off(saved, moment) - 5_000)
            ) {
                continue;
            }
            changes[key] = { ...place, moment: Math.round(moment) };
        }
    }
    if (Object.keys(changes).length) writeRecords(changes, { soon: true });
};

/** By a tap: here is where I go on from. */
export const savePlaceHere = (
    moment: number,
    { lat, lng }: { lat: number; lng: number },
) => {
    const session = room.get();
    if (!session) return;
    writeRecords(
        {
            [keyOf(moment, session.clientId)]: {
                moment: Math.round(moment),
                clientId: session.clientId,
                name: session.name,
                lat,
                lng,
                at: Math.round(gameNow()),
                byHand: true,
            } satisfies SavedPlace,
        },
        { soon: true },
    );
};

export const metresTo = (
    a: { lat: number; lng: number },
    b: { lat: number; lng: number },
) =>
    111_195 *
    Math.hypot(
        a.lat - b.lat,
        (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180),
    );

/** The moment whose places matter now; undefined once the game went on. */
export const currentMoment = computed(
    [gameClock, second, asks],
    (clock, _, all): Moment | undefined => {
        const now = gameNow();
        const moments = momentsOf(clock, now);
        if (!clock || !moments.length) return undefined;
        const [start, rest] = moments;
        if (
            rest &&
            (pauseAt(clock, now) || now - (rest.until ?? now) < BACK_MS)
        ) {
            return rest;
        }
        if (phaseOf(clock, now) === "hiding") return start;
        const asked = all.some((a) => !isBeforeRound(a, clock));
        // Later they are long on their way
        const late = now - seekingFrom(clock) > START_MS;
        return asked || late ? undefined : start;
    },
);

/**
 * How far each seeker is from their place, null while it is not known, and
 * whether they are surely there.
 */
export const placesNow = (
    moment: Moment,
    saved: SavedPlace[],
    list: Player[],
    now: number,
) =>
    saved
        .filter((p) => p.moment === Math.round(moment.at))
        .map((place) => {
            const location = list.find(
                (p) => p.clientId === place.clientId,
            )?.location;
            const age = location ? now - location.at : Infinity;
            const metres =
                location && age < LOCATION_FRESH_MS
                    ? metresTo(place, location)
                    : null;
            return {
                place,
                metres,
                there:
                    metres !== null &&
                    metres <= NEAR_M &&
                    age < CURRENT_MS &&
                    location!.accuracy <= EXACT_M,
            };
        });

/** One marker is for all who stood together. */
const whoIs = (first: SavedPlace, others: SavedPlace[]) =>
    others.length > 1
        ? `${others.length + 1} seekers`
        : teamText([first, ...others].map((p) => p.name || "Seeker"));

/** Saves the places and shows them on the map; returns how to stop. */
export const startPlaces = () => {
    let shown = "";
    const draw = () => {
        const moment = currentMoment.get();
        const list = moment
            ? savedPlaces
                  .get()
                  .filter((p) => p.moment === Math.round(moment.at))
            : [];
        const text = JSON.stringify([moment?.what, list]);
        if (text === shown) return;
        shown = text;
        mapOverlays.setKey(
            "places",
            list.length
                ? together(list, (p) => p, NEAR_M).map(([p, ...others]) => ({
                      type: "point" as const,
                      kind: "place" as const,
                      color: "#0B7A5B",
                      permanent: true,
                      // The seekers, who may stand here, have theirs beside
                      side: "bottom" as const,
                      id: p.clientId,
                      lat: p.lat,
                      lng: p.lng,
                      label:
                          moment!.what === "start"
                              ? `Start: ${whoIs(p, others)}`
                              : `Go on from here: ${whoIs(p, others)}, ${timeText(p.at)}`,
                  }))
                : undefined,
        );
    };
    let last = 0;
    const stops = [
        players.listen(save),
        second.listen((now) => {
            if (now - last < 5_000) return;
            last = now;
            save();
        }),
        savedPlaces.listen(draw),
        currentMoment.listen(draw),
    ];
    save();
    draw();
    return () => {
        stops.forEach((stop) => stop());
        mapOverlays.setKey("places", undefined);
    };
};
