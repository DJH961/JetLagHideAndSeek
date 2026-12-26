/** The map being compared with mine, kept until the app is closed. */
import { atom } from "nanostores";

import {
    additionalMapGeoLocations,
    mapGeoLocation,
    polyGeoJSON,
    questions,
} from "@/lib/context";
import { mapOverlays, type OverlayArea } from "@/lib/mapOverlays";
import type { Pattern } from "@/lib/questionStyle";

import { type AreaComparison, compareAreas } from "./compare";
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
        id: "both",
        label: "Both maps",
        color: "#009E73",
        pattern: "horizontal",
        dashed: false,
    },
    {
        id: "onlyMine",
        label: "Only mine",
        color: "#0072B2",
        pattern: "diagonal",
        dashed: false,
    },
    {
        id: "onlyTheirs",
        label: "Only theirs",
        color: "#D55E00",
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

function draw() {
    const result = compareResult.get();
    if (!comparing.get() || result.status !== "ready") {
        mapOverlays.setKey("compare", undefined);
        return;
    }
    const shown = compareLayers.get();
    const overlays: OverlayArea[] = [];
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

export async function runComparison() {
    running?.abort();
    const theirs = comparedMap.get();
    if (!theirs || !comparing.get()) return;
    const controller = (running = new AbortController());
    // An older result stays on screen while the new one is worked out.
    if (compareResult.get().status === "error") {
        compareResult.set({ status: "loading" });
    }
    try {
        const areas = await compareAreas(
            readMapState(),
            theirs,
            controller.signal,
        );
        if (controller.signal.aborted) return;
        compareResult.set({ status: "ready", areas });
    } catch {
        if (controller.signal.aborted) return;
        compareResult.set({ status: "error" });
    }
    draw();
}

export function showComparison() {
    if (!comparedMap.get()) return;
    comparing.set(true);
    draw();
    void runComparison();
}

export function startComparison(theirs: MapState) {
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
    comparing.set(false);
    draw();
}

export function removeComparison() {
    closeComparison();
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
