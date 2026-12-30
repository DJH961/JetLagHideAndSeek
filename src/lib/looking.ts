/** Whether anybody can see the map now, for news which must not be missed. */

/** Not with the phone in a pocket. */
export const isAwake = () =>
    typeof document === "undefined" || document.visibilityState === "visible";

/** Nor while a sheet lies over the map and all that is said on it. */
export const isLooking = () =>
    isAwake() &&
    (typeof document === "undefined" ||
        !document.querySelector?.("dialog[open]"));
