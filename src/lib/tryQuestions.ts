/**
 * Try questions: the hider asks themself what the seekers may ask. The assumed
 * seekers, the questions and the answers stay on this phone: nothing is put
 * into `questions`, a room, a link or a record.
 */
import { persistentAtom } from "@nanostores/persistent";
import * as turf from "@turf/turf";
import { computed } from "nanostores";

import { circlesOf, stopsFitting } from "@/components/hider/zones";
import { mapGeoJSON, trainStations } from "@/lib/context";
import type { Entry } from "@/lib/game/catalog";
import { houseRules, sizeNow } from "@/lib/game/ledger";
import { degreeStep, kindFields, lengthStart } from "@/lib/game/rules";
import { INITIAL_HIDER } from "@/lib/hider";
import type { Overlay } from "@/lib/mapOverlays";
import { nextTask } from "@/lib/nextTask";
import type { SeekerPoint } from "@/lib/seekersOnMap";
import { roundCount } from "@/lib/share/gameEvents";
import { weatherField } from "@/lib/weather";
import { leftOut, stationsIn, stationsLeft } from "@/lib/whatIf";
import { affectsArea } from "@/maps/answers";
import type { StationCircle } from "@/maps/api";
import { computeQuestionArea, type MapArea } from "@/maps/engine";
import { allStops } from "@/maps/geo-utils";
import { determineHiderAnswer, type HiderAnswer } from "@/maps/hiderAnswer";
import { type Question, questionSchema, type Units } from "@/maps/schema";
import { loadStations } from "@/maps/stations";
import type { Metric } from "@/maps/weather";

export type LatLng = { lat: number; lng: number };
export type Station = { id: string; name: string } & LatLng;

/** A question without the place it is asked from, which all of them share. */
export interface Tried {
    key: number;
    /** Such as "Radar 2 km". */
    label: string;
    /** `Entry.subject`, to tell whether it was really asked. */
    subject: string;
    id: Question["id"];
    data: Record<string, unknown>;
}

export interface TryState {
    mode: "now" | "tap";
    /** The assumed seekers. */
    at: LatLng | null;
    list: Tried[];
    /** A second station to compare with, by id. */
    compare: string | null;
}

export const NOTHING_TRIED: TryState = {
    mode: "now",
    at: null,
    list: [],
    compare: null,
};

export const tryState = persistentAtom<TryState>(
    "tryQuestions",
    NOTHING_TRIED,
    {
        encode: JSON.stringify,
        decode: (x) => ({ ...NOTHING_TRIED, ...JSON.parse(x) }),
    },
);
roundCount.listen(() => tryState.set(NOTHING_TRIED));

const update = (more: Partial<TryState>) =>
    tryState.set({ ...tryState.get(), ...more });

export const setSeekers = (mode: TryState["mode"], at: LatLng | null) =>
    update({ mode, at: at && { lat: at.lat, lng: at.lng } });

export const setCompare = (compare: string | null) => update({ compare });

export const removeTried = (key: number) =>
    update({ list: tryState.get().list.filter((x) => x.key !== key) });

/** What a question of the book says besides where it is asked from. */
export const triedData = (
    entry: Entry,
    more: { end?: LatLng; line?: string } = {},
): Record<string, unknown> => {
    const { type, value, level, distance } = entry;
    if (type === "radius") {
        return { radius: distance!.value, unit: distance!.unit };
    }
    if (type === "thermometer") {
        return { latB: more.end!.lat, lngB: more.end!.lng, distance };
    }
    if (type === "tentacles") {
        return {
            ...kindFields(type, value),
            radius: distance!.value,
            unit: distance!.unit,
        };
    }
    if (type === "weather") return { metric: value };
    return {
        ...kindFields(type, value),
        ...degreeStep(value, sizeNow.get()),
        ...(level !== undefined && { cat: { adminLevel: level } }),
        ...lengthStart(value!, houseRules.get()),
        ...(more.line && { line: more.line }),
    };
};

export const addTried = (
    entry: Entry,
    label: string,
    data: Record<string, unknown>,
) =>
    update({
        list: [
            ...tryState.get().list,
            {
                key: Math.random(),
                label,
                subject: entry.subject,
                id: entry.type as Question["id"],
                data,
            },
        ],
    });

/** The tried question as asked from there; never a part of `questions`. */
export const buildQuestion = (tried: Tried, at: LatLng): Question =>
    questionSchema.parse({
        id: tried.id,
        key: tried.key,
        data: {
            ...structuredClone(tried.data),
            ...(tried.id === "thermometer"
                ? { latA: at.lat, lngA: at.lng }
                : { lat: at.lat, lng: at.lng }),
            // As of now, which is when the seekers may ask
            ...(tried.id === "weather" && {
                field: weatherField(tried.data.metric as Metric) ?? undefined,
            }),
            answered: false,
            drag: false,
        },
    });

/**
 * The stations still possible; before the hider's map worked any out, all
 * stations of the game.
 */
export const stationPool = async (
    signal: AbortSignal,
): Promise<StationCircle[]> => {
    if (trainStations.get().length) return stationsLeft();
    const out = new Set(leftOut());
    const places = await loadStations(signal);
    return circlesOf(places, () => true).filter(
        (zone) => !out.has(zone.properties.properties.id),
    );
};

/** Of `pool`, the ids of those which stay when the question is answered so. */
const staying = async (
    question: Question,
    pool: StationCircle[],
    signal: AbortSignal,
): Promise<Set<string> | null> => {
    let left: StationCircle[];
    if (affectsArea(question)) {
        const map = mapGeoJSON.get() as MapArea | null;
        if (!map) return null;
        const area = await computeQuestionArea(
            structuredClone(question),
            map,
            signal,
        );
        left = await stationsIn(pool, area, [question], signal);
    } else {
        const fitting = new Set(
            await stopsFitting(
                question,
                allStops(pool.map((x) => x.properties)),
                signal,
            ),
        );
        left = pool.filter((zone) =>
            allStops([zone.properties]).some((stop) => fitting.has(stop)),
        );
    }
    return new Set(left.map((x) => x.properties.properties.id));
};

export interface Result {
    answer: HiderAnswer;
    /** Stations possible after this answer; null when not known. */
    left: Set<string> | null;
}

export interface Row {
    key: number;
    /** One for each station asked about, in their order. */
    results: Result[];
}

const failed: HiderAnswer = {
    status: "unknown",
    basis: "station",
    message: "Could not work this out.",
};

/** What each station would answer, and what that answer would leave. */
export const tryOne = async (
    tried: Tried,
    at: LatLng,
    stations: Station[],
    pool: StationCircle[] | null,
    radius: number,
    unit: Units,
    signal: AbortSignal,
): Promise<Row> => {
    const known = new Map<string, Set<string> | null>();
    const results: Result[] = [];
    for (const station of stations) {
        let answer = failed as HiderAnswer;
        let left: Set<string> | null = null;
        try {
            const question = buildQuestion(tried, at);
            // About the station itself, as before any endgame
            answer = await determineHiderAnswer(
                question,
                { ...INITIAL_HIDER, enabled: true, endgame: "off", station },
                radius,
                unit,
                signal,
            );
            if (answer.status === "ok" && pool) {
                if (!known.has(answer.answerId)) {
                    known.set(
                        answer.answerId,
                        await staying(
                            {
                                ...question,
                                data: {
                                    ...question.data,
                                    ...answer.patch,
                                    answered: true,
                                },
                            } as Question,
                            pool,
                            signal,
                        ),
                    );
                }
                left = known.get(answer.answerId)!;
            }
        } catch (error) {
            signal.throwIfAborted();
            console.log(error);
        }
        results.push({ answer, left });
        await nextTask();
        signal.throwIfAborted();
    }
    return { key: tried.key, results };
};

/** Stations which all the answers leave; `counted`: of so many questions. */
export const together = (rows: Row[], index: number) => {
    let left = null as Set<string> | null;
    let counted = 0;
    for (const row of rows) {
        const own = row.results[index]?.left;
        if (!own) continue;
        counted++;
        const before: string[] = [...(left ?? own)];
        left = new Set(before.filter((id) => own.has(id)));
    }
    return { left, counted };
};

const COLOR = "#6B21A8";

/** The assumed seekers and what their tried questions cover. */
export const tryOverlays = ({ at, list }: TryState): Overlay[] => {
    if (!at) return [];
    const seekers: SeekerPoint = {
        type: "point",
        id: "try:seekers",
        kind: "seeker",
        lat: at.lat,
        lng: at.lng,
        label: "Assumed seekers",
        // A marker without it breaks the map, and all stores with it
        initials: "?",
        stale: false,
        color: COLOR,
        permanent: true,
    };
    const overlays: Overlay[] = [seekers];
    for (const { key, id, label, data } of list) {
        const own = data as {
            radius?: number;
            unit?: Units;
            latB?: number;
            lngB?: number;
        };
        if ((id === "radius" || id === "tentacles") && own.radius) {
            overlays.push({
                type: "area",
                id: `try:${key}`,
                area: turf.circle([at.lng, at.lat], own.radius, {
                    units: own.unit,
                    steps: 64,
                }),
                fill: COLOR,
                fillOpacity: 0,
                stroke: COLOR,
                dashed: true,
                label: `Tried: ${label}`,
                quiet: true,
            });
        }
        if (id === "thermometer") {
            overlays.push({
                type: "split",
                id: `try:${key}`,
                from: at,
                to: { lat: own.latB!, lng: own.lngB! },
                reach: 0,
                way: true,
                label: "Tried",
                faint: true,
            });
        }
    }
    return overlays;
};

/** Whether there is anything to work out. */
export const hasTried = computed(tryState, ({ list }) => list.length > 0);
