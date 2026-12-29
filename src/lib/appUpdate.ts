/** Which version of the app this is, and whether a newer one is loaded. */
import { atom } from "nanostores";

declare const __BUILT_AT__: string | undefined;

/** When this version was made; empty in tests. */
export const builtAt = typeof __BUILT_AT__ === "undefined" ? "" : __BUILT_AT__;

/** A newer version is loaded and shows after a reload. */
export const updateReady = atom(false);

/** Looks for one now; false if that is not possible, as without signal. */
export const checkForUpdate = async () => {
    try {
        const worker = await navigator.serviceWorker?.getRegistration();
        await worker?.update();
        return !!worker;
    } catch {
        return false;
    }
};
