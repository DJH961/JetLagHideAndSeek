/**
 * Prepares the game area by itself while in a room. The first phone to finish
 * hands its downloads to the others, encrypted like everything else in a room,
 * so that they need no map server. They hold places, stations and lines only.
 */
import {
    cancelPrepare,
    currentAreaKey,
    importPrepared,
    isUntouchedArea,
    prepareArea,
    preparedArea,
    preparedData,
    prepareRun,
} from "@/lib/prepareArea";

import { createSnapshot, loadSnapshot } from "./api";
import {
    publishPrepared,
    room,
    roomStatus,
    sharedPrepared,
} from "./roomSession";

interface SharedArea {
    /** The area it was prepared for, as in `currentAreaKey`. */
    key: string;
    parts: { id: string; key: string }[];
}

/** Characters per part: far below the server's limit of 1 MB once deflated. */
const PART_LENGTH = 2_000_000;
const MAX_PARTS = 12;
/** Several settings changing at once start one run. */
const SETTLE_MS = 1500;
const RETRY_MS = 60_000;
const MAX_RETRIES = 3;

export const parseShared = (value: any): SharedArea | null => {
    const parts = value?.parts;
    const valid =
        typeof value?.key === "string" &&
        Array.isArray(parts) &&
        parts.length > 0 &&
        parts.length <= MAX_PARTS &&
        parts.every(
            (x) => typeof x?.id === "string" && typeof x?.key === "string",
        );
    return valid ? value : null;
};

const download = async ({ parts }: SharedArea) => {
    const texts = await Promise.all(
        parts.map(({ id, key }) => loadSnapshot<string>(id, key)),
    );
    await importPrepared(JSON.parse(texts.join("")));
};

const upload = async (areaKey: string) => {
    const roomId = room.get()?.id;
    // Prepared earlier: this only collects what the phone has already stored
    if (preparedData.get()?.key !== areaKey) await prepareArea();
    const data = preparedData.get();
    if (data?.key !== areaKey) return;

    const text = JSON.stringify(data.items);
    if (text.length > PART_LENGTH * MAX_PARTS) return;
    const parts: SharedArea["parts"] = [];
    for (let i = 0; i < text.length; i += PART_LENGTH) {
        parts.push(await createSnapshot(text.slice(i, i + PART_LENGTH)));
    }
    const outdated =
        room.get()?.id !== roomId ||
        currentAreaKey.get() !== areaKey ||
        // Another phone was faster
        parseShared(sharedPrepared())?.key === areaKey;
    if (!outdated) publishPrepared({ key: areaKey, parts });
};

/** Returns the function which stops it again. */
export const startRoomPrepare = () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let retries = 0;
    let handled = "";
    const tried = new Set<string>();

    const retry = (run: () => unknown) => {
        clearTimeout(retryTimer);
        if (retries >= MAX_RETRIES) return;
        retries++;
        retryTimer = setTimeout(run, RETRY_MS);
    };

    const step = async () => {
        const areaKey = currentAreaKey.get();
        const shared = parseShared(sharedPrepared());
        if (preparedArea.get()?.key === areaKey) {
            if (shared?.key === areaKey) return;
            await upload(areaKey).catch((error) => {
                console.log(error);
                retry(again);
            });
            return;
        }
        if (shared?.key === areaKey && !tried.has(shared.parts[0].id)) {
            tried.add(shared.parts[0].id);
            cancelPrepare();
            // Whatever is missing afterwards is downloaded the usual way
            await download(shared).catch((error) => console.log(error));
            if (!room.get() || currentAreaKey.get() !== areaKey) return;
        }
        await prepareArea();
    };

    const check = () => {
        const session = room.get();
        const { state, lastSyncAt } = roomStatus.get();
        if (!session || state === "gone" || !lastSyncAt || isUntouchedArea()) {
            handled = "";
            clearTimeout(timer);
            clearTimeout(retryTimer);
            return;
        }
        const key = currentAreaKey.get();
        const situation = [
            session.id,
            key,
            preparedArea.get()?.key === key,
            parseShared(sharedPrepared())?.key === key,
        ].join();
        if (situation === handled) return;
        handled = situation;
        retries = 0;
        clearTimeout(retryTimer);
        clearTimeout(timer);
        timer = setTimeout(() => void step(), SETTLE_MS);
    };
    const again = () => {
        handled = "";
        const count = retries;
        check();
        retries = count;
    };

    const stops = [
        room.listen(check),
        roomStatus.listen(check),
        currentAreaKey.listen(check),
        preparedArea.listen(check),
        prepareRun.listen((run) => {
            if (!room.get() || run?.state !== "done" || !run.failures) return;
            const { failures } = run;
            retry(() => {
                if (room.get()) void prepareArea(failures);
            });
        }),
    ];
    check();

    return () => {
        clearTimeout(timer);
        clearTimeout(retryTimer);
        stops.forEach((stop) => stop());
    };
};
