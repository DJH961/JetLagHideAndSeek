/**
 * Gets what some questions need ahead of time, so that none of them has to be
 * waited for in the game: metro lines, water, heights and land. Quietly and one
 * after the other; what is stored already costs next to nothing.
 */
import * as turf from "@turf/turf";

import { mapGeoJSON, polyGeoJSON } from "@/lib/context";
import type { RequestOptions } from "@/maps/api";
import { heightAt } from "@/maps/heights";
import { landmassName } from "@/maps/landmass";
import { prepareMetro } from "@/maps/metro";
import { prepareWaters } from "@/maps/questions/measuring";

import { currentAreaKey, preparedArea } from "./prepareArea";

/** Rejects only when aborted: each question says itself when it cannot load. */
export const loadAhead = async (
    bbox: number[],
    /** `onData` gets what is worth sending to the other phones. */
    { signal, onData }: Pick<RequestOptions, "signal" | "onData"> = {},
) => {
    const [west, south, east, north] = bbox;
    const middle = { lat: (south + north) / 2, lng: (west + east) / 2 };
    const steps = [
        () =>
            prepareMetro(turf.bboxPolygon(bbox as any), {
                signal,
                onData: onData ?? (() => {}),
            }),
        // Several MB, so each phone gets it itself
        () => prepareWaters({ signal, onData: () => {} }),
        () => heightAt(middle, middle, { signal }),
        () => landmassName(middle, { signal }),
    ];
    for (const step of steps) {
        await step().catch(() => {});
        signal?.throwIfAborted();
    }
};

/** After the start, when the phone has better things to do. */
const DELAY_MS = 8000;

/** For a prepared area, also one which another phone has prepared. */
export const startWarmUp = () => {
    let done = "";
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
        clearTimeout(timer);
        const key = currentAreaKey.get();
        if (done === key || preparedArea.get()?.key !== key) return;
        timer = setTimeout(() => {
            const area = polyGeoJSON.get() ?? mapGeoJSON.get();
            if (!area?.features.length || !navigator.onLine) return;
            done = key;
            void loadAhead(turf.bbox(area));
        }, DELAY_MS);
    };
    const stops = [
        preparedArea.subscribe(check),
        currentAreaKey.listen(check),
        mapGeoJSON.listen(check),
    ];
    window.addEventListener("online", check);
    return () => {
        clearTimeout(timer);
        stops.forEach((stop) => stop());
        window.removeEventListener("online", check);
    };
};
