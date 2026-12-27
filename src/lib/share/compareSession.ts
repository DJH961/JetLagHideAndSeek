/** The map being compared with mine, kept until the app is closed. */
import { atom } from "nanostores";

import {
    additionalMapGeoLocations,
    defaultUnit,
    mapGeoLocation,
    polyGeoJSON,
    questions,
} from "@/lib/context";
import { mapOverlays, type Overlay, type OverlayArea } from "@/lib/mapOverlays";
import { questionNumber } from "@/lib/numbering";
import type { Pattern } from "@/lib/questionStyle";
import type { Question } from "@/maps/schema";

import {
    type AreaComparison,
    checkedFor,
    checkZones,
    compareAreas,
    compareQuestions,
    copyQuestion,
    type DifferentPair,
    type Effect,
    pairEffect,
    reachDifference,
    type ZoneCheck,
} from "./compare";
import {
    type MapState,
    parseMapState,
    readMapState,
    serializeMapState,
} from "./mapState";

const STORAGE_KEY = "comparedMap";

const restore = (): MapState | null => {
    try {
        const text = globalThis.sessionStorage?.getItem(STORAGE_KEY);
        return text ? parseMapState(text) : null;
    } catch {
        return null;
    }
};

export const comparedMap = atom<MapState | null>(restore());
/** Whether the comparison is on screen and on the map. */
export const comparing = atom(false);

export type Layer = "both" | "onlyMine" | "onlyTheirs";

export const LAYERS: {
    id: Layer;
    label: string;
    color: string;
    pattern: Pattern;
    dashed: boolean;
}[] = [
    {
        id: "onlyMine",
        label: "Only you",
        color: "#0072B2",
        pattern: "diagonal",
        dashed: false,
    },
    {
        id: "both",
        label: "Both",
        color: "#6B7280",
        pattern: "horizontal",
        dashed: false,
    },
    {
        id: "onlyTheirs",
        label: "Only them",
        color: "#E69F00",
        pattern: "dots",
        dashed: true,
    },
];

export const compareLayers = atom<Record<Layer, boolean>>({
    both: true,
    onlyMine: true,
    onlyTheirs: true,
});

export const compareResult = atom<
    | { status: "loading" }
    | { status: "ready"; areas: AreaComparison }
    | { status: "error" }
>({ status: "loading" });

/** By the key of my question: does their pin change what it is about? */
export const zoneChecks = atom<
    Record<number, { for: string; check: ZoneCheck }>
>({});
/** By the key of my question; missing while still being worked out. */
export const compareEffects = atom<Record<number, Effect | "error">>({});
/** What each effect was worked out for, as `checkedFor`. */
export const effectsFor = atom<Record<number, string>>({});
/** The pair shown on the map instead of the comparison areas. */
export const shownPair = atom<DifferentPair | null>(null);
/** What the user chose for one difference; `rank` keeps its place. */
export type Decision = { rank: number } & (
    | { kind: "kept"; sig: string }
    | { kind: "took"; pair: DifferentPair }
    | { kind: "added"; theirs: Question }
);
/** By card: `m` and my key, or `t` and theirs for one I don't have. */
export const decisions = atom<Record<string, Decision>>({});

/** Their pins as ghosts and what would change with them. */
function pairOverlays(pair: DifferentPair): Overlay[] {
    const overlays: Overlay[] = [];
    const effect = compareEffects.get()[pair.mine.key];
    const popup = {
        title: "With their pin",
        text: "Compared with your remaining area",
        action: "Back to comparison",
        run: () => showPair(null),
    };
    if (effect && effect !== "error") {
        for (const [id, area, color, pattern, label, dashed] of [
            ["removed", effect.removed, "#D55E00", "diagonal", "Removed", true],
            ["added", effect.added, "#0072B2", "dots", "Added", false],
        ] as const) {
            if (!area) continue;
            overlays.push({
                type: "area",
                id: `pair-${id}`,
                area,
                fill: color,
                fillOpacity: 0.45,
                stroke: color,
                dashed,
                pattern,
                label,
                popup,
            });
        }
    }
    // The places each pin is about, and the border between them
    const check = zoneChecks.get()[pair.mine.key]?.check;
    if (check?.status === "flip") {
        const reach = check.mine.members
            ? reachDifference(check.mine, check.theirs)
            : null;
        const places = [
            ...(reach?.mine ?? [check.mine.place]),
            ...(reach?.theirs ?? [check.theirs.place]),
        ];
        places.forEach((place, i) => {
            if (!place) return;
            overlays.push({
                type: "point",
                id: `pair-place-${i}`,
                kind: "place",
                lat: place.lat,
                lng: place.lng,
                label: place.name,
            });
        });
        [check.mine.area, check.theirs.area].forEach((area, i) => {
            if (!area) return;
            overlays.push({
                type: "area",
                id: `pair-border-${i}`,
                area: area as OverlayArea["area"],
                fill: "#14202B",
                fillOpacity: 0,
                stroke: "#14202B",
                dashed: i === 1,
            });
        });
    }
    const mine = pair.mine.data as any;
    const theirs = pair.theirs.data as any;
    const ends =
        pair.theirs.id === "thermometer"
            ? [
                  ["A", "Their start"],
                  ["B", "Their end"],
              ]
            : [["", "Theirs"]];
    const number = questionNumber(questions.get(), pair.mine.key);
    for (const [end, label] of ends) {
        overlays.push({
            type: "point",
            id: `pair-pin${end}`,
            kind: "place",
            lat: theirs[`lat${end}`],
            lng: theirs[`lng${end}`],
            label,
            number: number || undefined,
            from: { lat: mine[`lat${end}`], lng: mine[`lng${end}`] },
        });
    }
    return overlays;
}

function draw() {
    const result = compareResult.get();
    if (!comparing.get() || result.status !== "ready") {
        mapOverlays.setKey("compare", undefined);
        return;
    }
    const pair = shownPair.get();
    if (pair) {
        mapOverlays.setKey("compare", pairOverlays(pair));
        return;
    }
    const shown = compareLayers.get();
    const overlays: Overlay[] = [];
    for (const { id, label, color, pattern, dashed } of LAYERS) {
        const area = result.areas[id];
        if (!area || !shown[id]) continue;
        overlays.push({
            type: "area",
            id: `compare-${id}`,
            area,
            fill: color,
            fillOpacity: 0.3,
            stroke: color,
            dashed,
            pattern,
            label,
        });
    }
    mapOverlays.setKey("compare", overlays);
}

let running: AbortController | null = null;

async function checkAll(pairs: DifferentPair[], signal: AbortSignal) {
    for (const pair of pairs) {
        let check: ZoneCheck;
        try {
            check = await checkZones(pair, defaultUnit.get(), signal);
        } catch {
            return; // Aborted
        }
        if (signal.aborted) return;
        zoneChecks.set({
            ...zoneChecks.get(),
            [pair.mine.key]: { for: checkedFor(pair), check },
        });
        if (shownPair.get()?.mine.key === pair.mine.key) draw();
    }
}

export async function runComparison() {
    running?.abort();
    const theirs = comparedMap.get();
    if (!theirs || !comparing.get()) return;
    const controller = (running = new AbortController());
    // An older result stays on screen while the new one is worked out.
    if (compareResult.get().status === "error") {
        compareResult.set({ status: "loading" });
    }
    const mine = readMapState();
    const { different } = compareQuestions(mine.questions, theirs.questions);
    // A pin shown on the map follows my edits.
    const shown = shownPair.get()?.mine.key;
    shownPair.set(different.find((x) => x.mine.key === shown) ?? null);
    // Alongside the areas, and whether or not those can be worked out
    const checked = checkAll(different, controller.signal);
    let areas: AreaComparison;
    try {
        areas = await compareAreas(mine, theirs, controller.signal);
        if (controller.signal.aborted) return;
        compareResult.set({ status: "ready", areas });
    } catch {
        if (controller.signal.aborted) return;
        compareResult.set({ status: "error" });
        draw();
        return;
    }
    draw();
    await checked;
    if (controller.signal.aborted) return;

    // After the areas are on screen: what each difference changes
    for (const pair of different) {
        let effect: Effect | "error";
        try {
            // Lets the screen and the map keep up between questions
            await new Promise((resolve) => setTimeout(resolve));
            effect = await pairEffect(
                areas,
                mine.questions,
                pair,
                controller.signal,
            );
        } catch {
            effect = "error";
        }
        if (controller.signal.aborted) return;
        compareEffects.set({
            ...compareEffects.get(),
            [pair.mine.key]: effect,
        });
        effectsFor.set({
            ...effectsFor.get(),
            [pair.mine.key]: checkedFor(pair),
        });
        if (shownPair.get()?.mine.key === pair.mine.key) draw();
    }
}

export function showPair(pair: DifferentPair | null) {
    shownPair.set(pair);
    draw();
}

const decide = (id: string, decision: Decision) =>
    decisions.set({ ...decisions.get(), [id]: decision });

/** Leaves my question as it is, until either version changes. */
export function keepMine(id: string, sig: string, rank: number) {
    decide(id, { kind: "kept", sig, rank });
    showPair(null);
}

/** Replaces my questions with theirs, remembering mine for undoing. */
export function takeTheirs(pairs: DifferentPair[], rank: number) {
    for (const pair of pairs) {
        decide(`m${pair.mine.key}`, { kind: "took", pair, rank });
        copyQuestion(pair.theirs, pair.mine.key);
    }
    showPair(null);
}

/** Adds a question of theirs which I don't have. */
export function addTheirs(theirs: Question, rank: number) {
    decide(`t${theirs.key}`, { kind: "added", theirs, rank });
    copyQuestion(theirs);
}

export function undoDecision(id: string) {
    const { [id]: decision, ...rest } = decisions.get();
    if (!decision) return;
    decisions.set(rest);
    if (decision.kind === "took") copyQuestion(decision.pair.mine);
    if (decision.kind === "added") {
        questions.set(
            questions.get().filter((q) => q.key !== decision.theirs.key),
        );
    }
}

const forgetPairs = () => {
    zoneChecks.set({});
    compareEffects.set({});
    effectsFor.set({});
    decisions.set({});
    shownPair.set(null);
};

export function showComparison() {
    if (!comparedMap.get()) return;
    comparing.set(true);
    draw();
    void runComparison();
}

export function startComparison(theirs: MapState) {
    forgetPairs();
    comparedMap.set(theirs);
    try {
        globalThis.sessionStorage?.setItem(
            STORAGE_KEY,
            serializeMapState(theirs),
        );
    } catch {
        // Kept in memory only
    }
    compareResult.set({ status: "loading" });
    showComparison();
}

/** Takes it off the screen; the other map is kept. */
export function closeComparison() {
    running?.abort();
    shownPair.set(null);
    comparing.set(false);
    draw();
}

export function removeComparison() {
    closeComparison();
    forgetPairs();
    comparedMap.set(null);
    compareResult.set({ status: "loading" });
    try {
        globalThis.sessionStorage?.removeItem(STORAGE_KEY);
    } catch {
        // Nothing was stored
    }
}

export function toggleLayer(id: Layer) {
    const layers = compareLayers.get();
    compareLayers.set({ ...layers, [id]: !layers[id] });
    draw();
}

/** Keeps the comparison up to date with my map. Returns how to stop. */
export function watchComparison() {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
        clearTimeout(timer);
        if (comparing.get()) timer = setTimeout(runComparison, 500);
    };
    const stop = [
        questions,
        mapGeoLocation,
        additionalMapGeoLocations,
        polyGeoJSON,
    ].map((store) =>
        (store as { listen: (run: () => void) => () => void }).listen(later),
    );
    return () => {
        clearTimeout(timer);
        stop.forEach((remove) => remove());
    };
}
