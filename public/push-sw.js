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

/* For a server which says what happened. The present one sends nothing. */
const KINDS = {
    curse: "New curse",
    lifted: "Curse lifted",
    freed: "Curse no longer blocks questions",
    done: "Curse done: lift it?",
    travel: "Thermometer started",
};

const kindOf = (data) => {
    try {
        return KINDS[data?.json().kind] ?? null;
    } catch {
        return null;
    }
};

const windows = () =>
    self.clients.matchAll({ type: "window", includeUncontrolled: true });

/* A push without content still has to show something. */
const showPush = async (data) => {
    const role = await pushRole();
    const said = kindOf(data);
    const icon = new URL("icon-192.png", self.registration.scope)
        .href;
    const visible = (await windows()).some(
        (c) => c.visibilityState === "visible",
    );
    // The app itself may have said it already, with more detail
    const [own] = (await self.registration.getNotifications())
        .filter(
            (n) =>
                n.tag.startsWith("jetlag-") &&
                !n.data?.push &&
                Date.now() - (n.data?.at ?? 0) < 30000,
        )
        .sort((a, b) => b.data.at - a.data.at);
    const tag =
        own?.tag ?? (role === "hider" ? "jetlag-question" : "jetlag-answer");
    const [old] = own
        ? [own]
        : await self.registration.getNotifications({ tag });
    const body =
        said ??
        (role === "hider"
            ? "New question or news from the seekers"
            : role === "seeker"
              ? "New answer or news from the hiders"
              : "News from your game");
    const told = old && Date.now() - (old.data?.at ?? 0) < 30000;
    await self.registration.showNotification(
        told ? old.title : "Hide and Seek",
        {
            body: told ? old.body : body,
            tag,
            icon,
            badge: new URL("badge-96.png", self.registration.scope).href,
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

self.addEventListener("push", (event) => event.waitUntil(showPush(event.data)));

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
