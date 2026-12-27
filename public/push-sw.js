/* Added to the service worker of the app: push and taps on notifications. */

/* What the app last said this phone is: "hider" or "seeker". */
const pushRole = async () => {
    try {
        const cache = await caches.open("jetlag-push");
        const saved = await cache.match(
            new URL("push-role", self.registration.scope),
        );
        return saved ? await saved.text() : null;
    } catch {
        return null;
    }
};

const windows = () =>
    self.clients.matchAll({ type: "window", includeUncontrolled: true });

/* A push has no content. Every one must show something. */
const showPush = async () => {
    const role = await pushRole();
    const tag = role === "hider" ? "jetlag-question" : "jetlag-answer";
    const body =
        role === "hider"
            ? "New question"
            : role === "seeker"
              ? "New answer"
              : "News from your game";
    const icon = new URL("android-chrome-192x192.png", self.registration.scope)
        .href;
    const visible = (await windows()).some(
        (c) => c.visibilityState === "visible",
    );
    const [old] = await self.registration.getNotifications({ tag });
    // The app itself may have said it already, with more detail
    const told = old && Date.now() - (old.data?.at ?? 0) < 30000;
    await self.registration.showNotification(
        told ? old.title : "Hide and Seek",
        {
            body: told ? old.body : body,
            tag,
            icon,
            renotify: !told && !visible,
            silent: visible,
            data: told ? old.data : { at: Date.now(), push: true },
        },
    );
    if (!visible) return;
    // The app on screen shows its own notice
    for (const n of await self.registration.getNotifications({ tag })) {
        n.close();
    }
};

self.addEventListener("push", (event) => event.waitUntil(showPush()));

const open = async (key) => {
    const [client] = await windows();
    if (client) {
        client.postMessage({ type: "jetlag-notice", key });
        return client.focus();
    }
    const hash = typeof key === "number" ? `#notice=${key}` : "";
    return self.clients.openWindow(self.registration.scope + hash);
};

self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    event.waitUntil(open(event.notification.data?.key));
});
