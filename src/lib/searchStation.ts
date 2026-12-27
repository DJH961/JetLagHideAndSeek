/**
 * The map of one hiding zone for the endgame: seekers search a station, hiders
 * look at their own stop, and both can be compared. Nothing here is written to
 * the questions; it only leaves the phone when the user shares it.
 */
import * as turf from "@turf/turf";
import _ from "lodash";
import { atom } from "nanostores";

import { stationOf, stopsOf } from "@/components/hider/useStationList";
import { narrowZone, spreadOf } from "@/components/hider/zones";
import {
    additionalMapGeoLocations,
    customStations,
    disabledStations,
    displayHidingZonesOptions,
    hidingRadius,
    hidingRadiusUnits,
    includeDefaultStations,
    mapGeoJSON,
    mapGeoLocation,
    mergeDuplicates,
    polyGeoJSON,
    questions,
    useCustomStations,
} from "@/lib/context";
import {
    hider,
    type HiderBasis,
    type HiderState,
    INITIAL_HIDER,
} from "@/lib/hider";
import { answerText, isSentCurrent } from "@/lib/hiderController";
import { questionNumber } from "@/lib/questionStyle";
import { roundCount } from "@/lib/share/gameEvents";
import { type SharedZone, sharedZones } from "@/lib/share/roomSession";
import { affectsArea, answerChoices, currentAnswerId } from "@/maps/answers";
import type { StationPlace } from "@/maps/api";
import { type Area, computeQuestionArea, type MapArea } from "@/maps/engine";
import { allStops, extractStationLabel, safeUnion } from "@/maps/geo-utils";
import {
    automaticBasis,
    determineBasis,
    determineHiderAnswer,
    hasFixedBasis,
} from "@/maps/hiderAnswer";
import { isLineQuestion, lineText } from "@/maps/lines";
import type { Question, Questions, Units } from "@/maps/schema";
import { loadStations } from "@/maps/stations";

/** What one side's map is made of; the same as what it can share. */
export type ZoneSpec = Pick<SharedZone, "station" | "stop" | "basis">;

export interface StationSearch {
    stationId: string;
    /** One location of the station; null for all of them. */
    stopId: string | null;
    /** Choices made on this map, by question key. */
    basis: Record<number, HiderBasis>;
    /** The hider looking at their own stop. */
    hider: boolean;
    /** Show what the other side shared instead of my own map. */
    theirs: boolean;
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
    stop: ZoneSpec["stop"];
    zone: Area;
    /** What is left to search; the whole zone when the answers leave nothing. */
    remaining: Area;
    rows: SearchRow[];
    /** Contradictions, to be shown prominently. */
    problems: string[];
    notices: string[];
}

export type SearchState =
    | { state: "loading" }
    | { state: "error"; message: string }
    | ({ state: "ready" } & SearchResult);

export const stationSearch = atom<StationSearch | null>(null);
/** My own map. */
export const mineState = atom<SearchState | null>(null);
/** The map on screen: mine or theirs. */
export const searchState = atom<SearchState | null>(null);

export const startSearch = (stationId: string) => {
    if (hider.get().enabled) return;
    stationSearch.set({
        stationId,
        stopId: null,
        basis: {},
        hider: false,
        theirs: false,
    });
};

export const showMyZone = () => {
    const { enabled, station } = hider.get();
    if (!enabled || !station) return;
    stationSearch.set({
        stationId: station.id,
        stopId: station.id,
        basis: {},
        hider: true,
        theirs: false,
    });
};

export const stopSearch = () => stationSearch.set(null);

const change = (patch: Partial<StationSearch>) => {
    const search = stationSearch.get();
    if (search) stationSearch.set({ ...search, ...patch });
};

export const setSearchStop = (stopId: string | null) => change({ stopId });
export const setSearchBasis = (key: number, basis: HiderBasis) =>
    change({ basis: { ...stationSearch.get()?.basis, [key]: basis } });
/** Back to what the answers really used. */
export const resetSearchBasis = () => change({ basis: {} });
export const showTheirs = (theirs: boolean) => change({ theirs });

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
    answered(list).some((q) => hiderBasisOf(q, state, radius, unit) === "spot");

/* --------------------------------------------------------------- comparing */

export type Difference =
    | { type: "station"; mine: string; theirs: string }
    | { type: "stop"; mine: ZoneSpec["stop"]; theirs: ZoneSpec["stop"] }
    | { type: "basis"; key: number; mine: HiderBasis; theirs: HiderBasis }
    | { type: "only-mine" | "only-theirs"; key: number };

/** Why two maps differ; empty for the same map. */
export const zoneDifferences = (
    mine: ZoneSpec,
    theirs: ZoneSpec,
): Difference[] => {
    const differences: Difference[] = [];
    if (mine.station.id !== theirs.station.id) {
        differences.push({
            type: "station",
            mine: mine.station.name,
            theirs: theirs.station.name,
        });
    } else if (mine.stop?.id !== theirs.stop?.id) {
        differences.push({
            type: "stop",
            mine: mine.stop,
            theirs: theirs.stop,
        });
    }
    const keys = _.uniq(
        [...Object.keys(mine.basis), ...Object.keys(theirs.basis)].map(Number),
    );
    for (const key of _.sortBy(keys)) {
        const a = mine.basis[key];
        const b = theirs.basis[key];
        if (!b) differences.push({ type: "only-mine", key });
        else if (!a) differences.push({ type: "only-theirs", key });
        else if (a !== b) {
            differences.push({ type: "basis", key, mine: a, theirs: b });
        }
    }
    return differences;
};

/** My map as it is compared, or as it would be shared. */
export const specOf = (found: SearchResult): ZoneSpec => ({
    station: { id: found.stationId, name: found.name },
    stop: found.stop,
    basis: Object.fromEntries(found.rows.map((x) => [x.key, x.basis])),
});

/**
 * What a hider shares: the basis the answers really used, not what they only
 * tried out on their own map.
 */
export const hiderSpecOf = (
    found: SearchResult,
    list: Questions,
    state: HiderState,
    radius: number,
    unit: Units,
): ZoneSpec => ({
    ...specOf(found),
    basis: Object.fromEntries(
        answered(list).map((q) => [
            q.key,
            hiderBasisOf(q, state, radius, unit),
        ]),
    ),
});

/* --------------------------------------------------------------- computing */

/** Below this many square metres nothing is left to search. */
const NOTHING = 50;

const errorText = (error: unknown) =>
    error instanceof Error ? error.message : String(error);

/** `area` minus what one question rules out; null when nothing is left. */
const cut = async (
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
    /** A location known without the station list: the hider's, or theirs. */
    stop?: ZoneSpec["stop"];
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
}

/** Null when the station is no longer part of the game. */
export const computeSearch = async (
    input: SearchInput,
    signal: AbortSignal,
): Promise<SearchResult | null> => {
    const { questions: list, radius, unit, mapData, fallback } = input;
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
    const stop: ZoneSpec["stop"] = one
        ? { id: one.id, lat: one.lat, lng: one.lng, detail: one.detail }
        : null;
    const zone = safeUnion(
        turf.featureCollection(
            searched.map((x) =>
                turf.circle(x.geometry.coordinates, radius, {
                    units: unit,
                    steps: 64,
                }),
            ),
        ),
    ) as Area;

    const problems: string[] = [];
    const notices: string[] = [];
    const rows: SearchRow[] = [];
    let remaining = zone;
    let emptied = false;
    // The locations which fit every station answer so far
    let fitting = searched;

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
        const row: SearchRow = {
            key: question.key,
            number,
            text: await describe(question, signal),
            basis,
            fixed,
            problem: false,
        };
        rows.push(row);

        try {
            if (basis === "spot") {
                if (emptied) continue;
                const next = await cut(question, remaining, {
                    mapData,
                    place,
                    radius,
                    unit,
                    signal,
                    points: async () => allStops(await allPlaces()),
                });
                if (next) {
                    remaining = next;
                } else {
                    emptied = true;
                    remaining = zone;
                    row.problem = true;
                    problems.push(
                        `Question ${number} leaves nothing of this zone.`,
                    );
                }
            } else if (input.check && fitting.length > 0) {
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
                            `Question ${number} can't be checked: ${result.message}`,
                        );
                    } else if (!truth && result.closeCall) {
                        notices.push(
                            `Question ${number} is a close call at this station.`,
                        );
                    }
                    // Only a clear contradiction rules a location out
                    fits.push(
                        result.status !== "ok" || truth || result.closeCall,
                    );
                }
                const passing = searched.filter((_, i) => fits[i]);
                const next = fitting.filter((x) => passing.includes(x));
                if (next.length === 0) {
                    const what = input.stopId ? "location" : "station";
                    row.problem = true;
                    problems.push(
                        passing.length === 0
                            ? `Question ${number} rules this ${what} out.`
                            : `Question ${number} rules out every location which fits the earlier answers.`,
                    );
                }
                fitting = next;
            }
        } catch (error) {
            signal.throwIfAborted();
            notices.push(
                `Question ${number} could not be applied: ${errorText(error)}`,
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
        problems,
        notices: _.uniq(notices),
    };
};

/* ----------------------------------------------------------------- running */

/** Bumped when data outside the questions changes. */
let revision = 0;

/** Computes one map into a store, only when its inputs changed. */
const runner = (store: typeof mineState) => {
    let request: AbortController | null = null;
    let shown = "";
    let subject = "";
    const clear = () => {
        request?.abort();
        shown = subject = "";
        store.set(null);
    };
    const run = (input: SearchInput | null) => {
        if (!input) return clear();
        const { fallback, mapData, ...rest } = input;
        // The hider's spot moves all the time and changes nothing here
        const signature = JSON.stringify([
            rest,
            fallback && _.omit(fallback, "spot"),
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
        if (next !== subject || store.get()?.state !== "ready") {
            store.set({ state: "loading" });
        }
        subject = next;
        computeSearch(input, controller.signal)
            .then((result) => {
                if (controller.signal.aborted) return;
                if (result) store.set({ state: "ready", ...result });
                else if (store === mineState) stopSearch();
                else {
                    store.set({
                        state: "error",
                        message: "Their station is not in your list.",
                    });
                }
            })
            .catch((error) => {
                if (controller.signal.aborted) return;
                console.log(error);
                shown = "";
                store.set({ state: "error", message: errorText(error) });
            });
    };
    return { run, clear };
};

const theirState = atom<SearchState | null>(null);
const mine = runner(mineState);
const theirs = runner(theirState);

const publishShown = () =>
    searchState.set(
        stationSearch.get()?.theirs ? theirState.get() : mineState.get(),
    );

const run = () => {
    const search = stationSearch.get();
    if (!search) {
        mine.clear();
        theirs.clear();
        publishShown();
        return;
    }
    const own = hider.get();
    const common = {
        questions: questions.get(),
        radius: hidingRadius.get(),
        unit: hidingRadiusUnits.get(),
        mapData: mapGeoJSON.get() as MapArea | null,
    };
    mine.run({
        ...common,
        stationId: search.stationId,
        stopId: search.stopId,
        ...(search.hider &&
            own.station && { stop: own.station, name: own.station.name }),
        basis: search.basis,
        fallback: search.hider ? own : null,
        check: !search.hider,
    });
    const shared = sharedZones.get()[search.hider ? "seeker" : "hider"];
    if (search.theirs && !shared) {
        // Taken back meanwhile
        stationSearch.set({ ...search, theirs: false });
        return;
    }
    theirs.run(
        search.theirs && shared
            ? {
                  ...common,
                  stationId: shared.station.id,
                  stopId: shared.stop?.id ?? null,
                  stop: shared.stop,
                  name: shared.station.name,
                  basis: shared.basis,
                  fallback: null,
                  // Their map is a seekers' map when I am the hider
                  check: search.hider,
              }
            : null,
    );
    publishShown();
};

/** The mode ends by itself when it no longer fits who is looking. */
const leaveIfOver = () => {
    const search = stationSearch.get();
    if (!search) return false;
    const { enabled, station } = hider.get();
    const over = search.hider
        ? !enabled || station?.id !== search.stationId
        : enabled;
    if (over) stopSearch();
    return over;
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
    roundCount.listen(stopSearch);
    mineState.listen(publishShown);
    theirState.listen(publishShown);
    [questions, hidingRadius, hidingRadiusUnits, sharedZones].forEach((store) =>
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
