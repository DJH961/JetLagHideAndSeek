/**
 * Mediocre Travel Agent: the hiders send the seekers to a place which must be
 * farther from the hiders than the seekers were. So the hiders are on the
 * seekers' side of the line halfway between the two, which cuts the map as a
 * thermometer does. The trip is part of the curse, so older versions of the
 * app keep it and it goes with the round.
 */
import * as turf from "@turf/turf";
import { atom, computed } from "nanostores";

import { questions } from "@/lib/context";
import type { Question, Questions } from "@/maps/schema";

import { curses, gameClock, gameNow, records, writeRecords } from "./ledger";
import type { Curse } from "./model";
import { MINUTE } from "./rules";

export const TRAVEL_AGENT = "mediocre-travel-agent";
const NAME = "Mediocre Travel Agent";

export type Trip = NonNullable<Curse["trip"]>;
type Spot = { lat: number; lng: number };

/** Also one played as a card of one's own. */
export const isTripCurse = ({ card, name }: Pick<Curse, "card" | "name">) =>
    card === TRAVEL_AGENT ||
    (!card && name.toLowerCase().includes("travel agent"));

const apart = (a: Spot, b: Spot) =>
    turf.distance([a.lng, a.lat], [b.lng, b.lat], { units: "meters" });

/** Closer together, the line between them says nothing. */
const LEAST_M = 10;

/** Every trip of the round, oldest first; also of a curse which is over. */
export const tripCurses = computed(curses, (all) =>
    all.filter((c) => isTripCurse(c) || c.trip),
);

/** Apart from the keys of questions, and the same on every phone. */
const keyOf = (id: string) =>
    -1_000_000 -
    [...id].reduce((sum, x) => (sum * 31 + x.charCodeAt(0)) % 1e9, 7);

/** What the map makes of it; null while one of the two places is missing. */
export const clueOf = (
    { to, from }: Partial<Trip>,
    id = "",
    at = 0,
): Question | null =>
    to && from && apart(to, from) >= LEAST_M
        ? ({
              id: "thermometer",
              key: keyOf(id),
              data: {
                  latA: to.lat,
                  lngA: to.lng,
                  // Where the seekers were: decides whether it was endgame
                  latB: from.lat,
                  lngB: from.lng,
                  warmer: true,
                  answered: true,
                  submittedAt: at,
                  colorA: "violet",
                  colorB: "violet",
                  drag: false,
                  collapsed: true,
                  hidden: false,
                  trip: true,
              },
          } as unknown as Question)
        : null;

export const isClue = (question: Question) =>
    (question.data as { trip?: true }).trip === true;

let lastClues: { text: string; value: Questions } = { text: "[]", value: [] };
export const tripClues = computed(tripCurses, (all): Questions => {
    const value = all.flatMap((c) => clueOf(c.trip ?? {}, c.id, c.at) ?? []);
    // Curses change for many reasons, and the map takes long to compute
    const text = JSON.stringify(value);
    if (text !== lastClues.text) lastClues = { text, value };
    return lastClues.value;
});

/** All that cuts the map: the questions, and after them the trips. */
export const mapCuts = computed(
    [questions, tripClues],
    (list, clues): Questions => (clues.length ? [...list, ...clues] : list),
);

export const TRIP_LABEL = "travel agent's place";

const round = ({ lat, lng }: Spot) => ({
    lat: +lat.toFixed(6),
    lng: +lng.toFixed(6),
});
export const cleanTrip = ({ to, from }: Trip): Trip => ({
    to: { ...round(to), ...(to.name && { name: to.name.slice(0, 80) }) },
    ...(from && { from: round(from) }),
});

const put = (curse: Curse) =>
    writeRecords({ [`q:curse-${curse.id}`]: curse }, { soon: true });

/** Trips changed on this phone, which it need not be told of. */
export const ownTrips = new Set<string>();

/**
 * Adds, changes or (with null) removes the trip of a curse. Without a curse,
 * as one played with the card alone, a finished one is written for it.
 */
export const saveTrip = (id: string | null, trip: Trip | null) => {
    const found =
        id !== null
            ? (records.get()[`q:curse-${id}`] as Curse | undefined)
            : undefined;
    if (found) {
        ownTrips.add(found.id);
        put({ ...found, trip: trip ? cleanTrip(trip) : undefined });
        return found.id;
    }
    if (!trip) return null;
    // Long enough ago that nobody is told of a curse played or lifted
    const at = Math.max(
        gameClock.get()?.hidingFrom ?? 0,
        Math.round(gameNow() - 16 * MINUTE),
    );
    const made = `${Math.round(gameNow()).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    ownTrips.add(made);
    put({
        id: made,
        card: TRAVEL_AGENT,
        name: NAME,
        task: "",
        at,
        until: null,
        blocks: false,
        liftedAt: at,
        trip: cleanTrip(trip),
    });
    return made;
};

/** Whether the card allows the place, as seen from where the hider counts. */
export const isFarther = (me: Spot, { to, from }: Trip) =>
    !from || apart(me, to) > apart(me, from);

/** The trip being edited: the id of its curse, null for a new one. */
export const editedTrip = atom<{ id: string | null } | null>(null);
/** The trip being chosen, shown on the map of this phone only. */
export const draftTrip = atom<Partial<Trip> | null>(null);
