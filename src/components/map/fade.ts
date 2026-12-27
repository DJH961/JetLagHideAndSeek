/** Soft changes on the map, so that nothing pops in or blinks out. */
import * as L from "leaflet";

export const FADE_MS = 280;

const still = () =>
    typeof window === "undefined" ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

const elementsOf = (layer: L.Layer): Element[] => {
    if (layer instanceof L.LayerGroup) {
        return layer.getLayers().flatMap(elementsOf);
    }
    const element = (layer as L.Path | L.Marker).getElement?.();
    return element ? [element] : [];
};

export const fadeIn = (layer: L.Layer) => {
    if (still()) return;
    for (const element of elementsOf(layer)) {
        element.animate?.([{ opacity: 0, offset: 0 }], {
            duration: FADE_MS,
            easing: "ease-out",
        });
    }
};

/** Takes a layer away once it has faded. */
export const fadeOut = (layer: L.Layer) => {
    const elements = still() ? [] : elementsOf(layer);
    if (!elements[0]?.animate) {
        layer.remove();
        return;
    }
    for (const element of elements) {
        // On its way out it must not catch taps
        (element as HTMLElement).style.pointerEvents = "none";
        element.animate([{ opacity: 0, offset: 1 }], {
            duration: FADE_MS,
            easing: "ease-in",
            fill: "forwards",
        });
    }
    setTimeout(() => layer.remove(), FADE_MS);
};

const POLL_MS = 100;
const LONGEST_MS = 3500;

/**
 * Keeps everything on top of the map invisible while the app opens, then
 * shows it in one go. `ready` says when; it is never waited for too long.
 */
export const openSoftly = (map: L.Map, ready: () => boolean) => {
    const container = map.getContainer();
    container.classList.add("jl-soft", "jl-opening");
    const start = Date.now();
    let calm = 0;
    const show = () => {
        clearInterval(timer);
        container.classList.remove("jl-opening");
        setTimeout(() => container.classList.remove("jl-soft"), 500);
    };
    const timer = setInterval(() => {
        calm = ready() ? calm + 1 : 0;
        // Twice, as one part finishing may start the next
        if (calm >= 2 || Date.now() - start > LONGEST_MS) show();
    }, POLL_MS);
    return show;
};
