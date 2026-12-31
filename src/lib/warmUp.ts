/**
 * Gets what some questions need ahead of time, so that none of them has to be
 * waited for in the game: metro lines, water, heights and land. Quietly and one
 * after the other; what is stored already costs next to nothing.
 */
import * as turf from "@turf/turf";

import { mapGeoJSON, polyGeoJSON } from "@/lib/context";
import { houseRules } from "@/lib/game/ledger";
import { regionHere } from "@/lib/game/regionalGame";
import { regionOn } from "@/lib/game/rules";
import type { RequestOptions } from "@/maps/api";
import { loadOperators } from "@/maps/geo-utils/operators";
import { heightAt } from "@/maps/heights";
import { landmassName } from "@/maps/landmass";
import { prepareMetro } from "@/maps/metro";
import { prepareWaters } from "@/maps/questions/measuring";
import { loadAreaPlaces } from "@/maps/regional";

import { currentAreaKey, missingAhead, preparedArea } from "./prepareArea";

/** The places of the regional game, while one is on; nothing else has any. */
const loadRegional = async () => {
    const pack = regionOn(houseRules.get());
    if (pack?.placeData) await loadAreaPlaces(pack);
};

/**
 * Whether all of it is here now. Rejects only when aborted: each question says
 * itself when it cannot load.
 */
export const loadAhead = async (
    bbox: number[],
    /** `onData` gets what is worth sending to the other phones. */
    { signal, onData }: Pick<RequestOptions, "signal" | "onData"> = {},
) => {
    const [west, south, east, north] = bbox;
    const middle = { lat: (south + north) / 2, lng: (west + east) / 2 };
    const steps: (() => Promise<unknown>)[] = [
        loadOperators,
        () =>
            prepareMetro(turf.bboxPolygon(bbox as any), {
                signal,
                onData: onData ?? (() => {}),
            }),
        // Several MB, so each phone gets it itself
        () => prepareWaters({ signal, onData: () => {} }),
        () => heightAt(middle, middle, { signal }),
        () => landmassName(middle, { signal }),
        loadRegional,
    ];
    let complete = true;
    for (const step of steps) {
        await step().catch(() => (complete = false));
        signal?.throwIfAborted();
    }
    return complete;
};

/** After the start, when the phone has better things to do. */
const DELAY_MS = 8000;
/** After a failure, a few times; coming online starts anew. */
const RETRY_MS = 60_000;
const MAX_RETRIES = 3;

/** For a prepared area, also one which another phone has prepared. */
export const startWarmUp = () => {
    let done = "";
    let running: { key: string; controller: AbortController } | null = null;
    let retries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = async () => {
        const key = currentAreaKey.get();
        const area = polyGeoJSON.get() ?? mapGeoJSON.get();
        if (!area?.features.length || !navigator.onLine) return;
        const controller = new AbortController();
        const mine = { key, controller };
        running = mine;
        const complete = await loadAhead(turf.bbox(area), {
            signal: controller.signal,
        }).catch(() => null);
        if (running !== mine) return;
        running = null;
        if (complete) {
            done = key;
            if (missingAhead.get() === key) missingAhead.set(null);
            return;
        }
        missingAhead.set(key);
        if (retries >= MAX_RETRIES) return;
        retries++;
        check(RETRY_MS);
    };
    const check = (delay = DELAY_MS) => {
        clearTimeout(timer);
        const key = currentAreaKey.get();
        if (running && running.key !== key) {
            running.controller.abort();
            running = null;
        }
        if (running || done === key || preparedArea.get()?.key !== key) return;
        timer = setTimeout(() => void load(), delay);
    };
    const anew = () => {
        retries = 0;
        check();
    };

    // Small, so also for an area which was not prepared
    const regional = () => {
        if (navigator.onLine) loadRegional().catch(() => {});
    };

    const stops = [
        regionHere.subscribe(regional),
        houseRules.listen(regional),
        preparedArea.subscribe(anew),
        currentAreaKey.listen(anew),
        mapGeoJSON.listen(() => check()),
    ];
    window.addEventListener("online", anew);
    window.addEventListener("online", regional);
    return () => {
        clearTimeout(timer);
        running?.controller.abort();
        running = null;
        stops.forEach((stop) => stop());
        window.removeEventListener("online", anew);
        window.removeEventListener("online", regional);
    };
};
