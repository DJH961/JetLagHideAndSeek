/**
 * Notifications on the phone: who is told what, the system notification while
 * the app is in the background, and push for a closed app. `GameNotices.tsx`
 * connects this to the game.
 */
import { persistentAtom } from "@nanostores/persistent";
import { atom } from "nanostores";

import type { Ask, GameClock, Reply } from "@/lib/game/model";
import { deadlineOf, isRevealed } from "@/lib/game/model";

import { getPushKey, subscribePush, unsubscribePush } from "./api";
import type { GameEvent } from "./gameEvents";
import type { NotifyRequest } from "./types";

type Role = "seeker" | "hider";

/* Who is told what */

export interface Notice {
    /** For the toast in the app. */
    toast: string;
    /** For the lock screen: without the answer. */
    body: string;
    /** The same as `public/push-sw.js` uses, so that nothing shows twice. */
    tag: string;
}

export interface NoticeContext {
    hiding: boolean;
    /** As in `numbering.ts`; null when the question has none. */
    number: number | null;
    photo?: boolean;
    label: string;
    /** For questions on the map which have their answer. */
    answer: string | null;
    reply: Reply | undefined;
}

const OUTCOMES = {
    veto: "vetoed",
    cannot: "cannot answer",
    randomize: "randomized",
};

/** Null when this side is not to be told. */
export function curseNotice(
    what: "played" | "done" | "lifted" | "freed",
    name: string,
    hiding: boolean,
): Notice | null {
    if (hiding !== (what === "done")) return null;
    const text = {
        played: `Curse: ${name}`,
        done: `Seekers are done: ${name}`,
        lifted: `Curse lifted: ${name}`,
        freed: `No longer blocks questions: ${name}`,
    }[what];
    return { toast: text, body: text, tag: "jetlag-curse" };
}

/** Null when this side is not to be told. */
export function noticeFor(
    type: GameEvent["type"],
    { hiding, number, photo, label, answer, reply }: NoticeContext,
): Notice | null {
    if (type === "curse") return null;
    const forHiders =
        type === "submitted" || type === "minute" || type === "travel";
    if (hiding !== forHiders) return null;
    if (type === "travel") {
        const text = `Thermometer started, at least ${label}`;
        return { toast: text, body: text, tag: "jetlag-travel" };
    }
    const name =
        number === null
            ? label
            : `Question ${number}${photo ? " (photo)" : ""}`;
    if (type === "submitted") {
        const text =
            number === null
                ? `New question: ${label}`
                : `New question ${number}: ${label}`;
        return { toast: text, body: text, tag: "jetlag-question" };
    }
    if (type === "minute") {
        const text = `1 minute left: ${name}`;
        return { toast: text, body: text, tag: "jetlag-minute" };
    }
    if (type === "queued") {
        const text = `Asked: ${label}`;
        return { toast: text, body: text, tag: "jetlag-queued" };
    }
    const tag = "jetlag-answer";
    if (reply && reply.outcome !== "answered") {
        const text = `${name}: ${OUTCOMES[reply.outcome]}`;
        return { toast: text, body: text, tag };
    }
    return {
        toast: answer
            ? `${name} answered: ${answer}`
            : `${name} is answered${reply?.label ? `: ${reply.label}` : ""}`,
        body: `${name} is answered`,
        tag,
    };
}

/** For the side which did not take it back. */
export function undoNotice(by: Role, number: number | undefined): Notice {
    const name = number ? `question ${number}` : "a question";
    const text =
        by === "seeker"
            ? `${name[0].toUpperCase()}${name.slice(1)} was taken back`
            : `The hiders took back their answer to ${name}`;
    // The same tags, so that the notice it undoes is replaced
    const tag = by === "seeker" ? "jetlag-question" : "jetlag-answer";
    return { toast: text, body: text, tag };
}

/** For seekers: a hider corrected an answer they already had. */
export function correctionNotice(
    number: number | undefined,
    label: string,
): Notice {
    const name = number ? `question ${number}` : "a question";
    return {
        toast: `The hiders corrected the answer to ${name}: ${label}`,
        body: `The hiders corrected the answer to ${name}`,
        tag: "jetlag-answer",
    };
}

/** Whether an event is too old to be news, as after joining a room. */
export const isStale = (
    type: GameEvent["type"],
    ask: Ask | undefined,
    reply: Reply | undefined,
    now: number,
) => {
    if (type === "submitted") {
        return !!reply || (!!ask?.at && now - ask.at > 30 * 60_000);
    }
    return type === "answered" && !!reply && now - reply.revealAt > 15 * 60_000;
};

/** One notice per thing, however often the event comes. */
export const eventId = (
    event: GameEvent,
    ask: Ask | undefined,
    reply: Reply | undefined,
) =>
    event.type === "curse"
        ? `curse-${event.id}-${event.what}`
        : `${event.type}-${event.key}-${
              event.type === "answered" ? (reply?.at ?? "") : (ask?.at ?? "")
          }`;

/** Replies the seekers may now see; `seen` collects those already handled. */
export function revealedNews(
    replies: Reply[],
    seen: Set<string>,
    now: number,
): Reply[] {
    return replies.filter((reply) => {
        const id = `${reply.key}-${reply.at}`;
        if (seen.has(id) || !isRevealed(reply, now)) return false;
        seen.add(id);
        return true;
    });
}

/**
 * Answers which are not what the seekers saw before. `known` holds the label
 * last seen of each reply; a corrected one keeps its time.
 */
export function correctedAnswers(
    replies: Reply[],
    known: Record<string, string>,
    now: number,
) {
    const next: Record<string, string> = {};
    const news: Reply[] = [];
    for (const reply of replies) {
        const { key, at, outcome, label } = reply;
        if (outcome !== "answered" || !label || !isRevealed(reply, now)) {
            continue;
        }
        const id = `${key}-${at}`;
        next[id] = label;
        if (known[id] !== undefined && known[id] !== label) news.push(reply);
    }
    return { next, news };
}

/** Open questions with less than a minute left, each once. */
export function minuteWarnings(
    asks: Ask[],
    replies: Reply[],
    clock: GameClock | null,
    now: number,
    warned: Set<string>,
): Ask[] {
    const replied = new Set(replies.map((r) => r.key));
    return asks.filter((ask) => {
        if (!ask.at || replied.has(ask.key)) return false;
        const left = deadlineOf(ask, clock) - now;
        const id = `${ask.key}-${ask.at}`;
        if (left <= 0 || left > 60_000 || warned.has(id)) return false;
        warned.add(id);
        return true;
    });
}

/* What this phone tells the others through the server */

export interface SentRecord {
    value: unknown;
    clientId: string;
    pending?: unknown;
}

/**
 * The notices due for the records of this phone which the server has just
 * accepted. `told` collects what was said already.
 */
export function ownSends(
    before: Record<string, SentRecord>,
    after: Record<string, SentRecord>,
    { clientId, role, now }: { clientId: string; role: Role; now: number },
    told: Set<string>,
): NotifyRequest[] {
    const out: NotifyRequest[] = [];
    const once = (id: string, to: Role, at?: number) => {
        if (told.has(id)) return;
        told.add(id);
        out.push({ to, from: clientId, ...(at === undefined ? {} : { at }) });
    };
    for (const [key, record] of Object.entries(after)) {
        const was = before[key];
        if (!was?.pending || record.pending || record.clientId !== clientId) {
            continue;
        }
        const value = record.value as any;
        const reply = /^q:reply-(.+)$/.exec(key);
        if (reply) {
            if (role !== "hider") continue;
            if (value === null) {
                out.push({ to: "seeker", from: clientId, cancel: true });
                continue;
            }
            // Confirming the cards changes the record, but not the reply
            const id = `reply-${reply[1]}-${value.at}`;
            const later = value.revealAt > now ? value.revealAt : undefined;
            // A corrected answer is news of its own
            const said = `${id}-${value.label ?? ""}`;
            if (told.has(id) && later === undefined) {
                once(said, "seeker");
            } else {
                told.add(said);
                once(id, "seeker", later);
            }
        } else if (value === null) {
            continue;
        } else if (key.startsWith("q:travel-")) {
            if (role === "seeker") once(`${key}-${value.at}`, "hider");
        } else if (key.startsWith("q:curse-")) {
            const recent = (at: number) => now - at < 15 * 60_000;
            if (role === "seeker") {
                if (value.doneAt && !value.liftedAt && recent(value.doneAt)) {
                    once(`${key}-done-${value.doneAt}`, "hider");
                }
            } else if (value.liftedAt) {
                if (recent(value.liftedAt)) once(`${key}-lifted`, "seeker");
            } else if (value.freedAt) {
                if (recent(value.freedAt)) once(`${key}-freed`, "seeker");
            } else if (!value.doneAt && recent(value.at)) {
                once(`${key}-played`, "seeker");
            }
        } else if (key.startsWith("q:ask-")) {
            if (role === "seeker") once(`${key}-${value.at}`, "hider");
        } else if (/^q:-?[\d.e+-]+$/.test(key)) {
            const data = value.data ?? {};
            if (data.submittedAt === undefined) continue;
            const id = `${key}-${data.submittedAt}`;
            // Taking a crossed answer off again is not asking
            const undo = after[`q:undo-${key.slice(2)}`]?.value as any;
            if (
                role === "seeker" &&
                data.answered === false &&
                undo?.asked !== data.submittedAt
            ) {
                once(id, "hider");
            }
            // With a reply record, that one has told the seekers
            const replied = after[`q:reply-${key.slice(2)}`]?.value;
            if (role === "hider" && data.answered !== false && !replied) {
                once(`answer-${id}`, "seeker");
            }
        }
    }
    return out;
}

/* This phone */

export const notifyOn = persistentAtom<boolean>("notifyOn", false, {
    encode: JSON.stringify,
    decode: JSON.parse,
});

export type NotifyState = "unsupported" | "install" | "blocked" | "off" | "on";

export const notifyState = atom<NotifyState>("off");

/** Whether the server can reach this phone while the app is closed. */
export const pushState = atom<"unknown" | "push" | "none">("unknown");

const isIos = () =>
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

const isInstalled = () =>
    (navigator as { standalone?: boolean }).standalone === true ||
    window.matchMedia?.("(display-mode: standalone)").matches;

export function refreshNotifyState() {
    if (typeof window === "undefined") return;
    notifyState.set(
        isIos() && !isInstalled()
            ? "install"
            : !("Notification" in window) || !("serviceWorker" in navigator)
              ? "unsupported"
              : Notification.permission === "denied"
                ? "blocked"
                : Notification.permission === "granted" && notifyOn.get()
                  ? "on"
                  : "off",
    );
}

export const shouldShowSystem = (state: NotifyState, visible: boolean) =>
    state === "on" && !visible;

/** Waits for a worker that is just starting, as on the first visit. */
const registration = async () => {
    if (typeof navigator === "undefined" || !navigator.serviceWorker) return;
    const found = await navigator.serviceWorker.getRegistration();
    if (found?.active) return found;
    return Promise.race([
        navigator.serviceWorker.ready,
        new Promise<undefined>((done) => setTimeout(done, 10_000)),
    ]);
};

const show = async (
    { body, tag }: Pick<Notice, "body" | "tag">,
    key: number | null,
) => {
    const worker = await registration();
    if (!worker) return false;
    const old = await worker.getNotifications({ tag });
    await worker.showNotification("Hide and Seek", {
        body,
        tag,
        // Not twice when push was here first
        renotify: !old.some((n) => n.data?.push),
        icon: `${worker.scope}icon-192.png`,
        badge: `${worker.scope}badge-96.png`,
        data: { key, at: Date.now() },
    } as NotificationOptions);
    return true;
};

/** A system notification, only while the app is not on screen. */
export async function showSystemNotice(notice: Notice, key: number | null) {
    refreshNotifyState();
    const visible = document.visibilityState === "visible";
    if (!shouldShowSystem(notifyState.get(), visible)) return;
    await show(notice, key).catch(() => {});
}

export async function sendTestNotice() {
    const notice = { body: "Notifications work", tag: "jetlag-test" };
    return show(notice, null).catch(() => false);
}

export async function clearNotices() {
    const worker = await registration();
    const shown = (await worker?.getNotifications()) ?? [];
    shown.filter((n) => n.tag.startsWith("jetlag-")).forEach((n) => n.close());
}

/* Push */

export interface PushMember {
    room: string;
    clientId: string;
    role: Role;
}

const registered = persistentAtom<PushMember | null>("pushMember", null, {
    encode: JSON.stringify,
    decode: JSON.parse,
});

const noPush = (error: unknown) => {
    const status = (error as { status?: number })?.status;
    return status === 404 || status === 501;
};

let publicKey: string | null = null;

/** Asked early, as iOS wants to subscribe right after the tap. */
export async function findPush() {
    try {
        publicKey ??= await getPushKey();
        pushState.set("push");
    } catch (error) {
        if (noPush(error)) pushState.set("none");
    }
}

const rememberRole = async (role: Role) => {
    const worker = await registration();
    if (!worker || typeof caches === "undefined") return;
    const cache = await caches.open("jetlag-push");
    await cache.put(new URL("push-role", worker.scope), new Response(role));
};

const keyBytes = (key: string) =>
    Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
        c.charCodeAt(0),
    );

const subscription = async (key: string) => {
    const worker = await registration();
    if (!worker?.pushManager) return null;
    const wanted = keyBytes(key);
    const old = await worker.pushManager.getSubscription();
    const used = old?.options.applicationServerKey;
    if (old && used && new Uint8Array(used).join() === wanted.join()) {
        return old;
    }
    await old?.unsubscribe();
    return worker.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: wanted,
    });
};

/** Takes this phone off the server, as after leaving or turning off. */
const forget = async () => {
    const old = registered.get();
    if (!old) return;
    registered.set(null);
    // Ends the push even when the server can't be told now
    const worker = await registration();
    await (await worker?.pushManager?.getSubscription())?.unsubscribe();
    await unsubscribePush(old.room, old.clientId).catch(() => {});
};

const apply = async (member: PushMember | null) => {
    refreshNotifyState();
    if (!member || notifyState.get() !== "on") return forget();
    const old = registered.get();
    if (old && old.room !== member.room) await forget();
    await findPush();
    if (!publicKey) return;
    const made = await subscription(publicKey);
    if (!made) return;
    await rememberRole(member.role);
    await subscribePush(member.room, {
        clientId: member.clientId,
        role: member.role,
        subscription: { endpoint: made.endpoint },
    });
    registered.set(member);
    pushState.set("push");
};

let queue: Promise<void> = Promise.resolve();

/** Brings the server up to date; `member` is null outside of a room. */
export const syncPush = (member: PushMember | null) => {
    queue = queue
        .then(() => apply(member))
        .catch((error) => {
            // An old or unprepared server: notices while open still work
            if (noPush(error)) pushState.set("none");
        });
    return queue;
};

export async function turnOnNotifications() {
    if ((await Notification.requestPermission()) === "granted") {
        notifyOn.set(true);
    }
    refreshNotifyState();
}

export function turnOffNotifications() {
    notifyOn.set(false);
    refreshNotifyState();
}
