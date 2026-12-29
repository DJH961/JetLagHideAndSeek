/**
 * The map of one hiding zone for the endgame: seekers play the endgame at a
 * station, hiders look at their own stop. Nothing here is written to the
 * questions. The seekers of a room share which station they chose, nothing
 * else; what a hider looks at never leaves their phone.
 */
import { persistentAtom } from "@nanostores/persistent";
import * as turf from "@turf/turf";
import _ from "lodash";
import { atom, computed } from "nanostores";
import { toast } from "react-toastify";

import { stationOf, stopsOf } from "@/components/hider/useStationList";
import { narrowZone, spreadOf } from "@/components/hider/zones";
import { focusedQuestion } from "@/lib/appearance";
import {
    additionalMapGeoLocations,
    customStations,
    disabledStations,
    displayHidingZonesOptions,
    hidingRadiusUnits,
    includeDefaultStations,
    mapGeoJSON,
    mapGeoLocation,
    mergeDuplicates,
    polyGeoJSON,
    questions,
    useCustomStations,
} from "@/lib/context";
import { gameClock, houseRules } from "@/lib/game/ledger";
import { infoText } from "@/lib/game/mapInfo";
import type { HouseRules } from "@/lib/game/model";
import {
    hider,
    type HiderBasis,
    type HiderState,
    hidesLocation,
    INITIAL_HIDER,
    runningEndgame,
} from "@/lib/hider";
import { answerText, isSentCurrent } from "@/lib/hiderController";
import { questionNumber } from "@/lib/numbering";
import { curseTitle } from "@/lib/questionStyle";
import { roundCount } from "@/lib/share/gameEvents";
import { publishRecords, room } from "@/lib/share/roomSession";
import { zoneRadius } from "@/lib/zoneRadius";
import {
    affectsArea,
    type AnswerChoice,
    answerChoices,
    currentAnswerId,
    possibleAnswers,
} from "@/maps/answers";
import type { StationPlace } from "@/maps/api";
import {
    type Area,
    computeQuestionArea,
    type MapArea,
    withinEdge,
} from "@/maps/engine";
import { allStops, extractStationLabel, safeUnion } from "@/maps/geo-utils";
import {
    automaticBasis,
    determineBasis,
    determineHiderAnswer,
    hasFixedBasis,
    type HiderAnswer,
} from "@/maps/hiderAnswer";
import { isLineQuestion, lineText } from "@/maps/lines";
import type { Question, Questions, Units } from "@/maps/schema";
import { loadStations } from "@/maps/stations";

/** The one location of a station which is meant. */
export interface ZoneStop {
    id: string;
    lat: number;
    lng: number;
    detail?: string;
}

export interface StationSearch {
    stationId: string;
    /** One location of the station; null for all of them. */
    stopId: string | null;
    /** Choices made on this map, by question key. */
    basis: Record<number, HiderBasis>;
    /** The hider looking at their own stop. */
    hider: boolean;
}

export interface SearchRow {
    key: number;
    number: number;
    /** What was asked and answered, such as "Radar 2 km: Inside". */
    text: string;
    basis: HiderBasis;
    /** Always about the station, so there is nothing to switch. */
    fixed: boolean;
    /** This question contradicts the station, or leaves nothing of the zone. */
    problem: boolean;
}

export interface SearchResult {
    stationId: string;
    name: string;
    /** The station, with the searched locations as its stops. */
    place: StationPlace;
    /** Every location which could be picked. */
    locations: ReturnType<typeof stopsOf>;
    /** The one location meant; null for all locations. */
    stop: ZoneStop | null;
    zone: Area;
    /** What is left to search; the whole zone when the answers leave nothing. */
    remaining: Area;
    rows: SearchRow[];
    /** What questions are worked out on: with the zone, if it may leave. */
    mapData?: MapArea | null;
    /** Contradictions, to be shown prominently. */
    problems: string[];
    notices: string[];
}

export type SearchState =
    | { state: "loading" }
    | { state: "error"; message: string }
    | ({ state: "ready" } & SearchResult);

export const stationSearch = atom<StationSearch | null>(null);
export const searchState = atom<SearchState | null>(null);

/* ------------------------------------------------- the seekers' shared choice */

/** The station the seekers of a room play the endgame at. */
export interface SharedEndgame {
    id: string;
    stopId: string | null;
    by: string;
    /** Server milliseconds. */
    at: number;
}

export const ENDGAME_KEY = "q:endgame";

export const parseEndgame = (value: any): SharedEndgame | null => {
    const { id, stopId, by, at } = value ?? {};
    if (typeof id !== "string") return null;
    return {
        id,
        stopId: typeof stopId === "string" ? stopId : null,
        by: typeof by === "string" ? by : "",
        at: Number.isFinite(at) ? at : 0,
    };
};

let lastShared: { text: string; value: SharedEndgame | null } = {
    text: "null",
    value: null,
};
/** For seekers only: never to be shown or announced to hiders. */
export const sharedEndgame = computed(room, (session) => {
    const value = parseEndgame(session?.state.records[ENDGAME_KEY]?.value);
    const text = JSON.stringify(value);
    // The room changes with every sync, this hardly ever
    if (text !== lastShared.text) lastShared = { text, value };
    return lastShared.value;
});

const share = (id: string, stopId: string | null) => {
    const session = room.get();
    if (!session) return;
    const old = sharedEndgame.get();
    if (old?.id === id && old.stopId === stopId) return;
    const at = Math.round(Date.now() + (session.state.clockOffset ?? 0));
    publishRecords(
        { [ENDGAME_KEY]: { id, stopId, by: session.name, at } },
        { soon: true },
    );
};

/** The seeker's own running guess, so that a reload continues it. */
const ownGuess = persistentAtom<{
    stationId: string;
    stopId: string | null;
} | null>("endgameGuess", null, { encode: JSON.stringify, decode: JSON.parse });

/** In a room only while the shared choice is still this station. */
export const resumeSearch = () => {
    const own = ownGuess.get();
    if (!own || stationSearch.get() || hider.get().enabled) return;
    const shared = sharedEndgame.get();
    if (room.get() && shared?.id !== own.stationId) return;
    startSearch(own.stationId, shared?.stopId ?? own.stopId);
};

/** The choices made at a station, so that coming back loses nothing. */
const keptBasis = new Map<string, Record<number, HiderBasis>>();
roundCount.listen(() => keptBasis.clear());

/** The seekers' guess; hiders never learn of it. */
export const startSearch = (
    stationId: string,
    stopId: string | null = null,
) => {
    if (hider.get().enabled) return;
    const basis = keptBasis.get(stationId) ?? {};
    stationSearch.set({ stationId, stopId, basis, hider: false });
    ownGuess.set({ stationId, stopId });
    share(stationId, stopId);
};

export const showMyZone = () => {
    const { enabled, station } = hider.get();
    if (!enabled || !station || hidesLocation.get()) return;
    // The zone is what matters now, not the question looked at last
    focusedQuestion.set(null);
    stationSearch.set({
        stationId: station.id,
        stopId: station.id,
        basis: {},
        hider: true,
    });
};

/** Leaves the view on this phone only. */
export const stopSearch = () => {
    ownGuess.set(null);
    stationSearch.set(null);
};

/** "Stop endgame": back to all stations, for every seeker at this one. */
export const endSearch = () => {
    const search = stationSearch.get();
    if (
        search &&
        !search.hider &&
        sharedEndgame.get()?.id === search.stationId
    ) {
        publishRecords({ [ENDGAME_KEY]: null }, { soon: true });
    }
    if (search && !search.hider) keptBasis.set(search.stationId, search.basis);
    stopSearch();
};

const change = (patch: Partial<StationSearch>) => {
    const search = stationSearch.get();
    if (search) stationSearch.set({ ...search, ...patch });
};

export const setSearchStop = (stopId: string | null) => {
    const search = stationSearch.get();
    if (!search) return;
    change({ stopId });
    if (!search.hider) {
        ownGuess.set({ stationId: search.stationId, stopId });
    }
    if (!search.hider && sharedEndgame.get()?.id === search.stationId) {
        share(search.stationId, stopId);
    }
};
export const setSearchBasis = (key: number, basis: HiderBasis) =>
    change({ basis: { ...stationSearch.get()?.basis, [key]: basis } });
/** Back to what the answers really used. */
export const resetSearchBasis = () => change({ basis: {} });

/** Keeps a seeker who is at the shared station in step with it. */
const followShared = (
    next: SharedEndgame | null,
    previous: SharedEndgame | null | undefined,
) => {
    const search = stationSearch.get();
    if (!search || search.hider || !room.get()) return;
    if (!next) {
        if (previous?.id === search.stationId) stopSearch();
    } else if (next.id === search.stationId && next.stopId !== search.stopId) {
        change({ stopId: next.stopId });
    }
};

/* ------------------------------------------------------------- suggestions */

export interface Suggestion {
    /** Another seeker chose it, a tapped dot, standing there, the last one. */
    kind: "join" | "selected" | "near" | "last";
    id: string;
    stopId: string | null;
    by?: string;
    /** To remember that it was dismissed. */
    key: string;
}

/** The nearest station whose zone holds this point. */
export const stationAt = (
    point: { lat: number; lng: number },
    stations: StationPlace[],
    radius: number,
    unit: Units,
): string | null => {
    const near = stations.map((station) => ({
        id: station.properties.id,
        away: Math.min(
            ...allStops([station]).map((stop) =>
                turf.distance([point.lng, point.lat], stop, { units: unit }),
            ),
        ),
    }));
    const best = _.minBy(near, "away");
    return best && best.away <= radius ? best.id : null;
};

/** In a city one is always inside some zone, so this must be near the end. */
const FEW_STATIONS = 5;

/** What to offer a seeker on the map, or nothing. */
export const suggestEndgame = ({
    current,
    shared,
    selected,
    stations,
    me,
    radius,
    unit,
    dismissed,
}: {
    /** The station of the endgame this phone is in. */
    current: string | null;
    shared: SharedEndgame | null;
    /** The station tapped on the map; "" for none. */
    selected: string;
    /** Those still possible. */
    stations: StationPlace[];
    /** Where this seeker is, when they share it. */
    me: { lat: number; lng: number } | null;
    radius: number;
    unit: Units;
    dismissed: string[];
}): Suggestion | null => {
    const offers: Suggestion[] = [];
    const add = (
        kind: Suggestion["kind"],
        id: string,
        more: Partial<Suggestion> = {},
    ) => offers.push({ kind, id, stopId: null, key: `${kind}:${id}`, ...more });

    if (shared && shared.id !== current) {
        add("join", shared.id, {
            stopId: shared.stopId,
            by: shared.by,
            key: `join:${shared.id}:${shared.at}`,
        });
    }
    if (!current) {
        if (selected) add("selected", selected);
        const near =
            me &&
            stations.length <= FEW_STATIONS &&
            stationAt(me, stations, radius, unit);
        if (near) add("near", near);
        if (stations.length === 1) add("last", stations[0].properties.id);
    }
    return offers.find((x) => !dismissed.includes(x.key)) ?? null;
};

export const areaText = (squareMetres: number) => {
    const km2 = squareMetres / 1e6;
    return km2 > 0 && km2 < 0.01 ? "<0.01 km²" : `${km2.toFixed(2)} km²`;
};

export const shareText = (fraction: number) => {
    const percent = fraction * 100;
    return percent > 0 && percent < 1 ? "<1 %" : `${Math.round(percent)} %`;
};

/** Questions which count here: visible and answered. */
const answered = (list: Questions) =>
    list.filter((q) => !q.data.hidden && currentAnswerId(q) !== null);

/** What the hider's answer really used, or would use. */
export const hiderBasisOf = (
    question: Question,
    state: HiderState,
    radius: number,
    unit: Units,
): HiderBasis =>
    hasFixedBasis(question)
        ? "station"
        : isSentCurrent(question, state)
          ? state.sent[question.key].basis
          : determineBasis(question, state, radius, unit);

const NONE: ReadonlySet<number> = new Set();
let leftOut = NONE;
/**
 * Questions which have no place on the map while a hider looks at their own
 * zone: those counted from the station. One tapped in the list still shows.
 */
export const offZoneMap = computed(
    [stationSearch, questions, hider, focusedQuestion],
    (search, list, state, focus): ReadonlySet<number> => {
        if (!search?.hider) return (leftOut = NONE);
        const next = list
            .filter(
                (q) =>
                    q.key !== focus && zoneBasisOf(q, search, state) !== "spot",
            )
            .map((q) => q.key);
        // The hider's spot moves all the time, this hardly ever changes
        if (!_.isEqual(next, [...leftOut])) leftOut = new Set(next);
        return leftOut;
    },
);

/** What a question counts from on the map of the hider's own zone. */
export const zoneBasisOf = (
    question: Question,
    search: StationSearch,
    state: HiderState,
): HiderBasis =>
    hasFixedBasis(question)
        ? "station"
        : (search.basis[question.key] ??
          hiderBasisOf(
              question,
              state,
              zoneRadius.get(),
              hidingRadiusUnits.get(),
          ));

/** Whether "Show my zone" is worth offering. */
export const isHiderEndgame = (
    state: HiderState,
    list: Questions,
    radius: number,
    unit: Units,
    seekersInZone: number,
) =>
    seekersInZone > 0 ||
    state.endgame === "on" ||
    !!runningEndgame(state) ||
    answered(list).some((q) => hiderBasisOf(q, state, radius, unit) === "spot");

/* --------------------------------------------------------------- computing */

/** Below this many square metres nothing is left to search. */
const NOTHING = 50;

const errorText = (error: unknown) =>
    error instanceof Error ? error.message : String(error);

const calledOf = (list: Questions, question: Question) =>
    curseTitle(question) ?? `Question ${questionNumber(list, question.key)}`;

/** `area` minus what one question rules out; null when nothing is left. */
export const cutZone = async (
    question: Question,
    area: Area,
    context: {
        mapData: MapArea | null;
        place: StationPlace;
        radius: number;
        unit: Units;
        signal: AbortSignal;
        points: () => Promise<StationPlace[]>;
    },
): Promise<Area | null> => {
    const { mapData, place, radius, unit, signal } = context;
    let next: Area | null;
    if (affectsArea(question)) {
        if (!mapData) throw new Error("The game area is not loaded yet.");
        const possible = await computeQuestionArea(question, mapData, signal);
        next =
            possible &&
            turf.intersect(turf.featureCollection([area, possible]));
    } else {
        const station = turf.circle(place.geometry.coordinates, radius, {
            units: unit,
            properties: place,
        });
        const out = await narrowZone(question, turf.featureCollection([]), {
            station,
            points: await context.points(),
            spread: spreadOf(station),
            radius,
            unit,
            signal,
        });
        next = out.features.length
            ? turf.difference(turf.featureCollection([area, ...out.features]))
            : area;
    }
    return next && turf.area(next) > NOTHING ? next : null;
};

const describe = async (question: Question, signal: AbortSignal) => {
    const data = question.data as any;
    const curse = curseTitle(question);
    if (curse) return `${curse}: ${infoText(question, hider.get().enabled)}`;
    let label = "";
    try {
        const id = currentAnswerId(question);
        label =
            (await answerChoices(question, signal)).find((x) => x.id === id)
                ?.label ?? "";
    } catch {
        signal.throwIfAborted();
    }
    if (isLineQuestion(question) && data.line) {
        return `${lineText(data)}: ${label}`;
    }
    return answerText(question, label);
};

export interface SearchInput {
    stationId: string;
    /** A picked location of the station; null for all. */
    stopId: string | null;
    /** A location known without the station list: the hider's. */
    stop?: ZoneStop | null;
    name?: string;
    /** Choices; anything missing uses `fallback`. */
    basis: Record<number, HiderBasis>;
    /** The hider's real basis, or else the automatic rule. */
    fallback: HiderState | null;
    /** Whether station answers are checked against the station: for seekers. */
    check: boolean;
    questions: Questions;
    radius: number;
    unit: Units;
    /** The game area. */
    mapData: MapArea | null;
    edge?: HouseRules["edge"];
}

/** Null when the station is no longer part of the game. */
export const computeSearch = async (
    input: SearchInput,
    signal: AbortSignal,
): Promise<SearchResult | null> => {
    const { questions: list, radius, unit, fallback, edge } = input;
    if (!(radius > 0)) {
        throw new Error("Set a hiding zone radius above 0 under Setup.");
    }

    let places: StationPlace[] | null = null;
    const allPlaces = async () => (places ??= await loadStations(signal));

    let station: StationPlace;
    let stationId = input.stationId;
    let searched: StationPlace[];
    let choices: ReturnType<typeof stopsOf>;
    if (input.stop) {
        const { id, lat, lng } = input.stop;
        const name = input.name ?? "";
        station = turf.point([lng, lat], { id, name }) as StationPlace;
        searched = [station];
        choices = [{ id, name, lat, lng, detail: input.stop.detail ?? "" }];
        // The station this stop belongs to, so that both sides name the same
        try {
            const owner = (await allPlaces()).find((x) =>
                allStops([x]).some((s) => s.properties.id === id),
            );
            if (owner) {
                stationId = owner.properties.id;
                choices = stopsOf(owner).filter((x) => x.id === id);
            }
        } catch {
            signal.throwIfAborted();
        }
    } else {
        const found = (await allPlaces()).find(
            (x) => x.properties.id === input.stationId,
        );
        if (!found) return null;
        station = found;
        const stops = allStops([found]);
        const picked = stops.find((x) => x.properties.id === input.stopId);
        searched = picked ? [picked] : stops;
        choices = stopsOf(found);
    }
    signal.throwIfAborted();

    const name = input.name || String(extractStationLabel(station));
    const place: StationPlace =
        searched.length > 1
            ? { ...station, stops: searched }
            : { ...searched[0], stops: undefined };
    // A station with one location means that location
    const one =
        searched.length === 1
            ? choices.find((x) => x.id === searched[0].properties.id)
            : undefined;
    const stop: ZoneStop | null = one
        ? { id: one.id, lat: one.lat, lng: one.lng, detail: one.detail }
        : null;
    const circles = safeUnion(
        turf.featureCollection(
            searched.map((x) =>
                turf.circle(x.geometry.coordinates, radius, {
                    units: unit,
                    steps: 64,
                }),
            ),
        ),
    ) as Area;
    const zone = withinEdge(circles, input.mapData, edge);
    // Off the map counts too: answers have to reach there
    const mapData =
        edge === "zone" && input.mapData
            ? (turf.featureCollection([
                  safeUnion(
                      turf.featureCollection([
                          ...input.mapData.features,
                          circles,
                      ]),
                  ),
              ]) as MapArea)
            : input.mapData;

    const problems: string[] = [];
    const notices: string[] = [];
    const rows: SearchRow[] = [];
    let remaining = zone;
    let emptied = false;
    // The locations which fit every station answer so far
    let fitting = searched;

    /** Which locations the answer is true at, taken as the station. */
    const locationFits = async (question: Question) => {
        const called = calledOf(list, question);
        const fits: boolean[] = [];
        for (const location of searched) {
            const at = stationOf(location);
            const result = await determineHiderAnswer(
                question,
                {
                    ...INITIAL_HIDER,
                    enabled: true,
                    endgame: "off",
                    station: { ...at, name: at.name || name },
                },
                radius,
                unit,
                signal,
            );
            const truth =
                result.status === "ok" &&
                result.answerId === currentAnswerId(question);
            if (result.status !== "ok") {
                notices.push(
                    `${called} can't be checked: ${result.message}`,
                );
            } else if (!truth && result.closeCall) {
                notices.push(
                    `${called} is a close call at this station.`,
                );
            }
            // Only a clear contradiction rules a location out
            fits.push(result.status !== "ok" || truth || result.closeCall);
        }
        return fits;
    };
    const anyFits = async (question: Question) =>
        (await locationFits(question)).some(Boolean);

    for (const question of answered(list)) {
        const fixed = hasFixedBasis(question);
        const basis: HiderBasis = fixed
            ? "station"
            : (input.basis[question.key] ??
              (fallback
                  ? hiderBasisOf(question, fallback, radius, unit)
                  : automaticBasis(
                        question,
                        searched.map((x) => stationOf(x)),
                        radius,
                        unit,
                    )));
        const number = questionNumber(list, question.key);
        const called = calledOf(list, question);
        const row: SearchRow = {
            key: question.key,
            number,
            text: await describe(question, signal),
            basis,
            fixed,
            problem: false,
        };
        rows.push(row);

        /** For seekers: could it have been answered from a spot here? */
        const possibleFromSpot = async () =>
            !fixed &&
            !!(await cutZone(question, zone, {
                mapData,
                place,
                radius,
                unit,
                signal,
                points: async () => allStops(await allPlaces()),
            }));

        try {
            const stationFits =
                input.check && basis === "spot"
                    ? await anyFits(question)
                    : false;
            if (basis === "spot") {
                if (emptied) continue;
                const next = await cutZone(question, remaining, {
                    mapData,
                    place,
                    radius,
                    unit,
                    signal,
                    points: async () => allStops(await allPlaces()),
                });
                if (next) {
                    remaining = next;
                } else if (stationFits) {
                    notices.push(
                        `${called} fits the station, not what is left.`,
                    );
                } else {
                    emptied = true;
                    remaining = zone;
                    row.problem = true;
                    problems.push(
                        `${called} leaves nothing of this zone.`,
                    );
                }
            } else if (input.check && fitting.length > 0) {
                const fits = await locationFits(question);
                const passing = searched.filter((_, i) => fits[i]);
                const next = fitting.filter((x) => passing.includes(x));
                if (next.length === 0 && !(await possibleFromSpot())) {
                    const what = input.stopId ? "location" : "station";
                    row.problem = true;
                    problems.push(
                        passing.length === 0
                            ? `${called} rules this ${what} out.`
                            : `${called} rules out every location which fits the earlier answers.`,
                    );
                }
                if (next.length) fitting = next;
            }
        } catch (error) {
            signal.throwIfAborted();
            notices.push(
                `${called} could not be applied: ${errorText(error)}`,
            );
        }
        signal.throwIfAborted();
    }

    return {
        stationId,
        name,
        place,
        locations: choices,
        stop,
        zone,
        remaining,
        rows,
        mapData,
        problems,
        notices: _.uniq(notices),
    };
};

/** Do the answers so far fit this station: the numbers which speak against. */
export const checkStation = (found: Pick<SearchResult, "rows">) => {
    const against = found.rows
        .filter((row) => row.problem)
        .map((row) => row.number)
        .sort((a, b) => a - b);
    return { fits: against.length === 0, against };
};

/** 0 stands for a curse, which has no number. */
export const againstText = (against: number[]) => {
    const asked = against.filter(Boolean);
    const curse = asked.length < against.length;
    const list = `${asked.length === 1 ? "uestion" : "uestions"} ${asked.join(", ")}`;
    if (curse) {
        return asked.length
            ? `A curse and q${list} speak against it`
            : "A curse speaks against it";
    }
    return `Q${list} ${asked.length === 1 ? "speaks" : "speak"} against it`;
};

let watched = { station: "", against: [] as number[] };

/** Says so when a new answer contradicts the seekers' guess. */
const watchGuess = (found: SearchResult) => {
    const { against } = checkStation(found);
    const fresh =
        watched.station === found.stationId
            ? _.difference(against, watched.against)
            : [];
    watched = { station: found.stationId, against };
    if (fresh.length) {
        toast.warning(`${againstText(fresh)}: ${found.name}`, {
            toastId: "guess-contradicted",
        });
    }
};

/* ---------------------------------------------------------------- previews */

export interface ZoneAnswer extends AnswerChoice {
    /**
     * Where in the zone the hider would be; null when nowhere. Also there for
     * a question about the station, only to be looked at.
     */
    area: Area | null;
    /** For a question counted from the spot. */
    squareMetres?: number;
    /** For one about the station, which only rules it in or out. */
    fits?: boolean;
}

/** What a question counts from in the endgame, before it is answered. */
export const previewBasis = (
    question: Question,
    place: StationPlace,
    chosen: Record<number, HiderBasis>,
    radius: number,
    unit: Units,
): HiderBasis =>
    hasFixedBasis(question)
        ? "station"
        : (chosen[question.key] ??
          automaticBasis(
              question,
              allStops([place]).map((x) => stationOf(x)),
              radius,
              unit,
          ));

interface ZoneContext {
    basis: HiderBasis;
    radius: number;
    unit: Units;
    mapData: MapArea;
}
type Zone = Pick<SearchResult, "place" | "remaining" | "name" | "mapData">;

/** What is left of the zone, split into the ground of each answer. */
const splitZone = async (
    question: Question,
    { place, remaining, mapData: reached }: Zone,
    { radius, unit, mapData: gameArea }: ZoneContext,
    signal: AbortSignal,
): Promise<(AnswerChoice & { area: Area | null })[]> => {
    const mapData = reached ?? gameArea;
    if (affectsArea(question)) {
        const possible = await possibleAnswers(question, mapData, signal);
        return possible.map(({ area, ...choice }) => {
            const inside =
                area &&
                turf.intersect(turf.featureCollection([remaining, area]));
            return {
                ...choice,
                area: inside && turf.area(inside) > NOTHING ? inside : null,
            };
        });
    }

    const out: (AnswerChoice & { area: Area | null })[] = [];
    let points: StationPlace[] | null = null;
    for (const choice of await answerChoices(question, signal)) {
        const patched = {
            ...question,
            data: { ...question.data, ...choice.patch, answered: true },
        } as Question;
        const area = await cutZone(patched, remaining, {
            mapData,
            place,
            radius,
            unit,
            signal,
            points: async () =>
                (points ??= allStops(await loadStations(signal))),
        });
        out.push({ ...choice, area });
    }
    return out;
};

/** How each possible answer would cut what is left of the zone. */
export const zoneAnswers = async (
    question: Question,
    found: Zone,
    context: ZoneContext,
    signal: AbortSignal,
): Promise<ZoneAnswer[]> => {
    if (context.basis === "spot") {
        const split = await splitZone(question, found, context, signal);
        return split.map((answer) => ({
            ...answer,
            squareMetres: answer.area ? turf.area(answer.area) : 0,
        }));
    }

    const { radius, unit } = context;
    const results: HiderAnswer[] = [];
    for (const location of allStops([found.place])) {
        const at = stationOf(location);
        results.push(
            await determineHiderAnswer(
                question,
                {
                    ...INITIAL_HIDER,
                    enabled: true,
                    endgame: "off",
                    station: { ...at, name: at.name || found.name },
                },
                radius,
                unit,
                signal,
            ),
        );
    }
    // By the rules it cuts no ground, yet seekers want to see where it runs
    let split: Awaited<ReturnType<typeof splitZone>> = [];
    if (!hasFixedBasis(question)) {
        try {
            split = await splitZone(question, found, context, signal);
        } catch (error) {
            signal.throwIfAborted();
            console.log(error);
        }
    }
    const choices = await answerChoices(question, signal);
    return choices.map((choice) => ({
        ...choice,
        area: split.find((x) => x.id === choice.id)?.area ?? null,
        fits: results.some(
            (x) => x.status !== "ok" || x.closeCall || x.answerId === choice.id,
        ),
    }));
};

/* ----------------------------------------------------------------- running */

/** Bumped when data outside the questions changes. */
let revision = 0;
let request: AbortController | null = null;
let shown = "";
let subject = "";

/** What of the questions the map depends on: drafts only count by their place. */
const relevant = (list: Questions) =>
    list.map((q) => (q.data.hidden || currentAnswerId(q) === null ? q.key : q));

const clear = () => {
    request?.abort();
    shown = subject = "";
    searchState.set(null);
};

/** Computes the map, only when its inputs changed. */
const compute = (input: SearchInput) => {
    const { fallback, mapData, questions: list, ...rest } = input;
    // The hider's spot moves all the time and changes nothing here
    const signature = JSON.stringify([
        rest,
        relevant(list),
        fallback && _.omit(fallback, "spot", "endgameInside"),
        !!mapData,
        revision,
    ]);
    if (signature === shown) return;
    shown = signature;
    request?.abort();
    const controller = new AbortController();
    request = controller;
    // Never show one station's zone under another's name
    const next = `${input.stationId} ${input.stopId}`;
    if (next !== subject || searchState.get()?.state !== "ready") {
        searchState.set({ state: "loading" });
    }
    subject = next;
    computeSearch(input, controller.signal)
        .then((result) => {
            if (controller.signal.aborted) return;
            if (result) {
                searchState.set({ state: "ready", ...result });
                if (!fallback) watchGuess(result);
            } else stopSearch();
        })
        .catch((error) => {
            if (controller.signal.aborted) return;
            console.log(error);
            shown = "";
            searchState.set({ state: "error", message: errorText(error) });
        });
};

const run = () => {
    const search = stationSearch.get();
    if (!search) return clear();
    const own = hider.get();
    compute({
        questions: questions.get(),
        radius: zoneRadius.get(),
        unit: hidingRadiusUnits.get(),
        mapData: mapGeoJSON.get() as MapArea | null,
        stationId: search.stationId,
        stopId: search.stopId,
        ...(search.hider &&
            own.station && { stop: own.station, name: own.station.name }),
        basis: search.basis,
        fallback: search.hider ? own : null,
        check: !search.hider,
        edge: houseRules.get().edge,
    });
};

/** The mode ends by itself when it no longer fits who is looking. */
const leaveIfOver = () => {
    const search = stationSearch.get();
    if (!search) return false;
    const { enabled, station } = hider.get();
    const over = search.hider
        ? hidesLocation.get() || !enabled || station?.id !== search.stationId
        : enabled;
    if (over) {
        // Hidden for a screenshot only: it comes back with the location
        if (search.hider && hidesLocation.get()) followed = null;
        stopSearch();
    }
    return over;
};

/** The start of the endgame for which the hider's map was opened by itself. */
let followed: number | null = null;

/**
 * The hider's map goes to their zone when their endgame starts, and back when
 * it ends. Closed by hand it stays closed until the next start.
 */
const followEndgame = () => {
    const state = hider.get();
    const span =
        state.enabled && state.station && gameClock.get()?.foundAt == null
            ? runningEndgame(state)
            : null;
    if (!span) {
        if (followed !== null && stationSearch.get()?.hider) stopSearch();
        followed = null;
        return;
    }
    if (hidesLocation.get() || followed === span.from) return;
    followed = span.from;
    if (!stationSearch.get()?.hider) showMyZone();
};

let timer: ReturnType<typeof setTimeout> | undefined;
const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(run, 0);
};

let started = false;

export const startStationSearch = () => {
    if (started) return;
    started = true;

    stationSearch.listen(() => {
        if (!leaveIfOver()) run();
    });
    hider.listen(() => {
        if (!leaveIfOver() && stationSearch.get()) schedule();
    });
    hidesLocation.listen(leaveIfOver);
    [hider, hidesLocation, gameClock].forEach((store) =>
        (store as { listen: (fn: () => void) => () => void }).listen(
            followEndgame,
        ),
    );
    followEndgame();
    roundCount.listen(stopSearch);
    sharedEndgame.listen(followShared);
    sharedEndgame.subscribe(resumeSearch);
    [questions, zoneRadius, hidingRadiusUnits, houseRules].forEach((store) =>
        (store as { listen: (fn: () => void) => () => void }).listen(schedule),
    );
    [
        mapGeoJSON,
        polyGeoJSON,
        mapGeoLocation,
        additionalMapGeoLocations,
        customStations,
        useCustomStations,
        includeDefaultStations,
        mergeDuplicates,
        displayHidingZonesOptions,
        disabledStations,
    ].forEach((store) =>
        store.listen(() => {
            revision++;
            schedule();
        }),
    );
};
