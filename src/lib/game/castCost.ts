/**
 * Whether the hiders can pay for a curse now, as far as the app can tell. Only
 * for the hiders' own screen: nothing of it goes into a record.
 */
import { formatDistance, type GameSize } from "@/lib/edition";
import type { HiderState } from "@/lib/hider";
import { LOCATION_FRESH_MS, type Player } from "@/lib/share/gameRoom";
import { inEndgameAt } from "@/maps/hiderAnswer";

import { metres, type Spot } from "./cursePlace";
import { curseCard, outsideZone, taskText } from "./curses";
import { forSize, specOf } from "./curseSpecs";
import { SHOT_KM } from "./longShot";

export interface CastCost {
    /** As on the card. */
    text: string;
    /** "unknown": the app cannot check it, as for discarded cards. */
    status: "met" | "unmet" | "unknown";
    /** Why it is not met. */
    reason?: string;
}

export interface CastFacts {
    size: GameSize;
    now: number;
    me: Pick<HiderState, "spot" | "station" | "endgameSpans" | "endgame">;
    /** The hiders' place is hidden on this phone: nothing may tell of it. */
    hidden: boolean;
    players: Player[];
    /** When the last question of the round went out; null without any. */
    lastAsk: number | null;
    /** Radius of the hiding zone in metres. */
    radius: number;
    /** Every stop of the game's stations; null while not known. */
    stations: Spot[] | null;
    airports: Spot[] | null;
    /* Only once the curse is open */
    /** What the die said; null before it is rolled. */
    works?: boolean | null;
    watch?: { seconds: number; running: boolean };
    /** What the hiders wrote down. */
    values?: Record<string, string>;
    /** The place is chosen, or the circle holds; false while it is not so. */
    chosen?: boolean;
    /** What is against the chosen place. */
    problem?: string | null;
}

type Verdict = Omit<CastCost, "text">;

const MET: Verdict = { status: "met" };
const UNKNOWN: Verdict = { status: "unknown" };
const unmet = (reason: string): Verdict => ({ status: "unmet", reason });

/** So far from any station the seekers have to be, in metres. */
export const OFF_STATION: Record<string, number> = {
    quill: 150,
    "hide-and-seek-ception": 300,
};
export const AIRPORT_CARD = "planespotter";
const AIRPORT_M = 15_000;

/** The app itself does it once the curse is on. */
const BY_APP = [
    "impressionable-consumer",
    "gilded-inquiry",
    "empty-mind",
    "bermuda-triangle",
    "beholder",
    "pocketwatch",
];

const far = (value: number) => formatDistance({ value, unit: "meters" });

/** Nearest first; `sure` when every seeker shares a location which is fresh. */
const seekersFrom = (
    { players, now }: CastFacts,
    distance: (at: Spot) => number,
) => {
    const all = players.filter((p) => p.role === "seeker" && !p.isMe);
    const fresh = all
        .filter((p) => p.location && now - p.location.at < LOCATION_FRESH_MS)
        .map((p) => ({
            is: all.length > 1 ? `${p.name || "One seeker"} is` : "Seekers are",
            away: distance(p.location!),
        }))
        .sort((a, b) => a.away - b.away);
    return { fresh, sure: fresh.length > 0 && fresh.length === all.length };
};

const nearest = (places: Spot[]) => (at: Spot) =>
    places.reduce((least, p) => Math.min(least, metres(at, p)), Infinity);

/** It must hold for all of them. */
const seekersFar = (facts: CastFacts, need: number): Verdict => {
    const at = facts.me.spot ?? facts.me.station;
    if (!at || facts.hidden) return UNKNOWN;
    const { fresh, sure } = seekersFrom(facts, (p) => metres(at, p));
    if (fresh.length && fresh[0].away < need) {
        const { is, away } = fresh[0];
        return unmet(`${is} ${far(away)} away, must be ${far(need)}`);
    }
    return sure ? MET : UNKNOWN;
};

/** Where they are apart, the hiders choose whom it is for: one will do. */
const longShot = (facts: CastFacts): Verdict => {
    if (facts.chosen) return MET;
    const found = inShot(facts);
    // On the open curse: for the ones chosen it is not so, or not known
    return facts.chosen === false && found.status !== "unmet"
        ? unmet(
              `Not sure that they are within ${far(SHOT_KM[facts.size] * 1000)}`,
          )
        : found;
};

const inShot = (facts: CastFacts): Verdict => {
    const { station } = facts.me;
    if (!station || facts.hidden) return UNKNOWN;
    const need = SHOT_KM[facts.size] * 1000;
    const { fresh, sure } = seekersFrom(facts, (p) => metres(station, p));
    if (!sure) return UNKNOWN;
    const { is, away } = fresh[0];
    if (away > need) {
        return unmet(`${is} ${far(away)} away, must be within ${far(need)}`);
    }
    return fresh.every((s) => s.away <= need) ? MET : UNKNOWN;
};

const offStation = (facts: CastFacts, need: number): Verdict => {
    if (!facts.stations?.length) return UNKNOWN;
    const { fresh } = seekersFrom(facts, nearest(facts.stations));
    if (fresh.length && fresh[0].away < need) {
        const { is, away } = fresh[0];
        return unmet(`${is} ${far(away)} from a station, must be ${far(need)}`);
    }
    // There can be stations which are not part of the game
    return UNKNOWN;
};

const nearAirport = (facts: CastFacts): Verdict => {
    if (!facts.airports?.length) return UNKNOWN;
    const { fresh, sure } = seekersFrom(facts, nearest(facts.airports));
    const most = fresh.at(-1);
    if (most && most.away > AIRPORT_M) {
        return unmet(
            `${most.is} ${far(most.away)} from an airport, must be within ${far(AIRPORT_M)}`,
        );
    }
    return sure ? MET : UNKNOWN;
};

const lastInEndgame = ({ me, lastAsk, players }: CastFacts): Verdict => {
    if (lastAsk === null) return unmet("No question asked yet");
    if (me.endgame === "on" || inEndgameAt(me as HiderState, lastAsk)) {
        return MET;
    }
    // The endgame starts by their location, so without it nobody knows
    return players.some((p) => p.role === "seeker" && p.location)
        ? unmet("The last question was not in the endgame")
        : UNKNOWN;
};

const halvedZone = ({ me, hidden, radius }: CastFacts, factor: number) => {
    if (!me.station || !me.spot || hidden) return UNKNOWN;
    return outsideZone(me.station, me.spot, radius * factor, "meters")
        ? unmet("Your spot is outside the halved zone")
        : MET;
};

/** Before the curse is opened nobody knows whether they have begun. */
const watched = (card: string, { watch, values, size }: CastFacts): Verdict => {
    if (!watch) return UNKNOWN;
    const minutes = forSize(specOf(card).castWatch!.minutes, size);
    if (card === "strider") {
        if (watch.seconds >= minutes * 60) return MET;
        return unmet(
            watch.seconds
                ? `The clock ran ${Math.floor(watch.seconds / 60)} of ${minutes} min`
                : `The ${minutes} min clock has not run`,
        );
    }
    // The others are allowed up to so long, and what counts is the result
    const result = specOf(card).give?.[0];
    if (result && Number(values?.[result.id]) > 0) return MET;
    if (watch.running && watch.seconds < minutes * 60) {
        return unmet("The clock is still running");
    }
    return result
        ? unmet(`Not entered: ${result.label.toLowerCase()}`)
        : UNKNOWN;
};

const verdictOf = (card: string, facts: CastFacts): Verdict => {
    const spec = specOf(card);
    if (spec.far) return seekersFar(facts, forSize(spec.far, facts.size));
    if (spec.cast) {
        if (facts.works === undefined) return UNKNOWN;
        if (facts.works === null) return unmet("The die is not rolled yet");
        return facts.works ? MET : unmet("The die says it has no effect");
    }
    if (spec.castWatch) return watched(card, facts);
    if (card in OFF_STATION) return offStation(facts, OFF_STATION[card]);
    if (BY_APP.includes(card)) return MET;
    const factor = curseCard(card)?.zoneFactor ?? 1;
    if (factor < 1) return halvedZone(facts, factor);
    switch (card) {
        case "long-shot":
            return longShot(facts);
        case "mediocre-travel-agent":
            if (facts.problem) return unmet(facts.problem);
            return facts.chosen ? MET : UNKNOWN;
        case AIRPORT_CARD:
            return nearAirport(facts);
        case "rewind":
            return lastInEndgame(facts);
        default:
            return UNKNOWN;
    }
};

/** Null for what costs nothing, such as own curses. */
export const castCost = (
    card: string | undefined,
    facts: CastFacts,
): CastCost | null => {
    const cost = curseCard(card)?.cost;
    if (!card || !cost) return null;
    return { text: taskText(cost, facts.size), ...verdictOf(card, facts) };
};

/** Paid from the hand: cards, power-ups, time bonuses or curses. */
export const isDiscard = ({ text }: CastCost) => text.startsWith("Discard ");

/**
 * What the hiders have to say to it. Not every "cost" is paid: some must only
 * be true at the moment, and some come afterwards, by the curse itself.
 */
export type CostKind = "discard" | "effect" | "condition" | "deed";

export const costKind = (cost: CastCost): CostKind =>
    isDiscard(cost)
        ? "discard"
        : /^(Their next question is|No more draws|Your zone is)\b/.test(
                cost.text,
            )
          ? "effect"
          : /^(Seekers|You are|Their next stop|A place|Play it|Last question)\b/.test(
                  cost.text,
              )
            ? "condition"
            : "deed";
