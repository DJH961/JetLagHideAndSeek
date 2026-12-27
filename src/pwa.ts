/** Starts the service worker: offline use, and all notifications on Android. */
const base = import.meta.env.BASE_URL.replace(/\/?$/, "/");

// Asks the phone to keep the loaded areas; only once installed, as some
// browsers put up a question
if (window.matchMedia?.("(display-mode: standalone)").matches) {
    navigator.storage?.persist?.().catch(() => {});
}

if (import.meta.env.PROD && "serviceWorker" in navigator) {
    const started = Date.now();
    /** False on the first visit, when there is nothing older on screen. */
    const updating = !!navigator.serviceWorker.controller;
    let reloaded = false;
    const reload = () => {
        if (reloaded) return;
        reloaded = true;
        location.reload();
    };
    // A new version took over. Later on it waits until nobody looks, so that
    // nothing typed is lost
    navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!updating) return;
        if (Date.now() - started < 8000) return reload();
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "hidden") reload();
        });
    });
    navigator.serviceWorker
        .register(`${base}sw.js`, { scope: base })
        .catch((error) => console.warn("No service worker", error));
}
