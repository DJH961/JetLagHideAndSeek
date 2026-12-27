import { useStore } from "@nanostores/react";
import { ChevronDown, MapPinOff, X } from "lucide-react";
import { atom } from "nanostores";
import { useEffect } from "react";
import { toast } from "react-toastify";

import { panel, panelSize, showQuestion } from "@/lib/appearance";
import { questions } from "@/lib/context";
import { formatDistance } from "@/lib/edition";
import {
    askOf,
    asks,
    gameClock,
    gameNow,
    isPhotoKey,
    queue,
    replies,
    replyOf,
} from "@/lib/game/ledger";
import { hider } from "@/lib/hider";
import { notifyRoom } from "@/lib/share/api";
import { endgame } from "@/lib/share/endgame";
import { type GameEvent, gameEvent } from "@/lib/share/gameEvents";
import { locationState, stageOf } from "@/lib/share/gameRoom";
import {
    clearNotices,
    eventId,
    isStale,
    minuteWarnings,
    noticeFor,
    notifyOn,
    notifyState,
    ownSends,
    pushState,
    refreshNotifyState,
    revealedNews,
    showSystemNotice,
    syncPush,
} from "@/lib/share/notify";
import { room, syncNow } from "@/lib/share/roomSession";
import { turnOnLocation } from "@/lib/share/seekerLocation";
import { answerText, questionTitle } from "@/lib/share/send";
import type { NotifyRequest } from "@/lib/share/types";

const ring =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Whom the hider has seen; the banner stays slim for them. */
const acknowledged = atom<string[]>([]);

const distanceText = (value: number) =>
    value < 1000
        ? formatDistance({ value: Math.round(value), unit: "meters" })
        : formatDistance({ value: value / 1000, unit: "kilometers" });

/** For hiders: seekers are in the hiding zone. Silent, as sound gives away. */
export function EndgameBanner() {
    const inside = useStore(endgame);
    const seen = useStore(acknowledged);
    const active = inside.length > 0;
    const expanded = inside.some((s) => !seen.includes(s.clientId));

    useEffect(() => {
        // Whoever left counts as new when they come back
        const ids = inside.map((s) => s.clientId);
        const kept = acknowledged.get().filter((id) => ids.includes(id));
        if (kept.length !== acknowledged.get().length) acknowledged.set(kept);
    }, [inside]);

    useEffect(() => {
        if (!active) return;
        // Only the map is shown in fullscreen, which would hide the banner
        if (document.fullscreenElement) void document.exitFullscreen();
        navigator.vibrate?.([400, 150, 400, 150, 800]);
    }, [active]);

    return (
        <>
            {/* Always there, so that it is read out once, when it starts */}
            <div role="alert" className="sr-only">
                {active && "Endgame. Seekers in your hiding zone."}
            </div>
            {active && (
                <div className="relative z-[1040] shrink-0 bg-destructive pt-[env(safe-area-inset-top)] text-destructive-foreground">
                    <button
                        type="button"
                        aria-expanded={expanded}
                        className={`mx-auto flex min-h-11 w-full max-w-2xl items-center gap-3 px-4 text-left ${expanded ? "py-3" : "py-1"} ${ring}`}
                        onClick={() =>
                            acknowledged.set(
                                expanded ? inside.map((s) => s.clientId) : [],
                            )
                        }
                    >
                        <span className="min-w-0 flex-1 break-words">
                            <span
                                className={`block font-bold leading-tight ${expanded ? "text-[22px]" : "text-[15px]"}`}
                            >
                                Endgame: seekers in your hiding zone
                            </span>
                            {expanded &&
                                inside.map((s) => (
                                    <span
                                        key={s.clientId}
                                        className="mt-1 block text-[15px] tabular-nums"
                                    >
                                        {s.name}, {distanceText(s.metres)} from
                                        your station
                                    </span>
                                ))}
                        </span>
                        <ChevronDown
                            className={`size-5 shrink-0 ${expanded ? "rotate-180" : ""}`}
                            aria-hidden
                        />
                    </button>
                </div>
            )}
        </>
    );
}

const HIDE_MS = 15 * 60_000;
const stripHidden = atom(false);

/** For seekers whose location doesn't reach the room. */
export function LocationStrip() {
    const $room = useStore(room);
    const { enabled } = useStore(hider);
    const { state } = useStore(locationState);
    const hidden = useStore(stripHidden);
    const off = state === "off" || state === "failed";

    if (!$room || enabled || hidden || !(off || state === "blocked")) {
        return null;
    }

    return (
        <div
            role="status"
            className="pointer-events-auto flex w-[calc(100%-3.5rem)] items-center gap-2 self-start rounded-md border border-input bg-card py-1 pl-3 pr-1 text-card-foreground shadow"
        >
            <MapPinOff className="size-4 shrink-0" aria-hidden />
            <p className="min-w-0 flex-1 text-[13px] leading-snug">
                {off
                    ? "Your location is off. Hiders get no endgame warning."
                    : "Location is blocked for this site."}
            </p>
            <button
                type="button"
                className={`min-h-11 shrink-0 rounded-md bg-primary px-3 text-[13px] font-semibold text-primary-foreground ${ring}`}
                onClick={() => {
                    if (off) {
                        void turnOnLocation();
                        return;
                    }
                    panelSize.set("half");
                    panel.set("share");
                }}
            >
                {off ? "Turn on" : "How to fix"}
            </button>
            <button
                type="button"
                aria-label="Hide for 15 minutes"
                className={`flex size-11 shrink-0 items-center justify-center rounded-md ${ring}`}
                onClick={() => {
                    stripHidden.set(true);
                    setTimeout(() => stripHidden.set(false), HIDE_MS);
                }}
            >
                <X className="size-4" aria-hidden />
            </button>
        </div>
    );
}

const notice = (event: GameEvent, told: Set<string>) => {
    const hiding = hider.get().enabled;
    const ask = askOf(event.key);
    const reply = replyOf(event.key);
    const now = gameNow();
    if (isStale(event.type, ask, reply, now)) return;
    const list = questions.get();
    const index = isPhotoKey(event.key)
        ? -1
        : list.findIndex((q) => q.key === event.key);
    const question = index < 0 ? null : list[index];
    if (!question && !ask) return;
    const found = noticeFor(event.type, {
        hiding,
        number: question ? index + 1 : null,
        label: question ? questionTitle(question) : ask!.label,
        answer:
            question && stageOf(question) === "answered"
                ? answerText(question)
                : null,
        reply,
    });
    const id = eventId(event, ask, reply);
    if (!found || told.has(id)) return;
    told.add(id);
    void showSystemNotice(found, event.key);
    navigator.vibrate?.(200);
    toast(
        <button
            type="button"
            className={`min-h-11 w-full text-left text-[15px] font-semibold ${ring}`}
            onClick={() => openQuestion(event.key)}
        >
            {found.toast}
        </button>,
        { toastId: `game-${id}`, autoClose: 8000 },
    );
};

const openQuestion = (key: number) => {
    panelSize.set("half");
    showQuestion(key, "questions");
};

/** Replies which change no question, and photos held back until the deadline. */
const watchReplies = () => {
    const seen = new Set<string>();
    revealedNews(replies.get(), seen, gameNow());
    return () => {
        for (const { key, outcome } of revealedNews(
            replies.get(),
            seen,
            gameNow(),
        )) {
            if (outcome === "answered" && !isPhotoKey(key)) continue;
            if (!hider.get().enabled) gameEvent.set({ type: "answered", key });
        }
    };
};

const watchMinute = () => {
    const warned = new Set<string>();
    return () => {
        if (!room.get() || !hider.get().enabled) return;
        const due = minuteWarnings(
            asks.get(),
            replies.get(),
            gameClock.get(),
            gameNow(),
            warned,
        );
        for (const { key } of due) gameEvent.set({ type: "minute", key });
    };
};

/** The waiting question left the list because it was asked. */
const watchQueue = () =>
    queue.listen((next, old) => {
        if (!old || next?.key === old.key || hider.get().enabled) return;
        const { key } = old;
        // The question is put right after the list is cleared
        setTimeout(() => {
            if (askOf(key)) gameEvent.set({ type: "queued", key });
        });
    });

/** Tells the server to notify the others once it has what this phone did. */
const watchOwnActs = () => {
    const told = new Set<string>();
    const send = (id: string, body: NotifyRequest, retry: boolean) =>
        notifyRoom(id, body).catch((error) => {
            if (retry && (error as { status?: number }).status === 429) {
                setTimeout(() => void send(id, body, false), 3500);
            }
        });
    return room.listen((session, old) => {
        if (!session || !old || session.id !== old.id) return;
        // An old server or one without keys
        if (pushState.get() === "none") return;
        const due = ownSends(
            old.state.records,
            session.state.records,
            {
                clientId: session.clientId,
                role: session.role ?? "seeker",
                now: gameNow(),
            },
            told,
        );
        for (const body of due) void send(session.id, body, true);
    });
};

const member = () => {
    const session = room.get();
    return (
        session && {
            room: session.id,
            clientId: session.clientId,
            role: hider.get().enabled
                ? ("hider" as const)
                : ("seeker" as const),
        }
    );
};

/** Keeps the server's list of who to push to. */
const watchMembership = () => {
    let last: string | null = null;
    const update = (force = false) => {
        const next = member();
        const text = JSON.stringify([next, notifyOn.get()]);
        if (text === last && !force) return;
        last = text;
        void syncPush(next);
    };
    const retry = () => {
        if (document.visibilityState === "visible") update(true);
    };
    const stops = [
        room.listen(() => update()),
        hider.listen(() => update()),
        notifyOn.listen(() => update()),
    ];
    // Also after being offline
    window.addEventListener("online", retry);
    update();
    return () => {
        stops.forEach((stop) => stop());
        window.removeEventListener("online", retry);
    };
};

/** How often the room is looked at while the app is in the background. */
const HIDDEN_POLL_MS = 10_000;

/** A tapped notification: from the service worker, or in the address. */
const watchTaps = () => {
    const match = /^#notice=(-?[\d.e+-]+)$/.exec(window.location.hash);
    if (match) {
        window.history.replaceState(
            window.history.state,
            "",
            window.location.pathname + window.location.search,
        );
        openQuestion(Number(match[1]));
    }
    const onMessage = ({ data }: MessageEvent) => {
        if (data?.type === "jetlag-notice" && typeof data.key === "number") {
            openQuestion(data.key);
        }
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    navigator.serviceWorker?.startMessages?.();
    return () =>
        navigator.serviceWorker?.removeEventListener("message", onMessage);
};

const startNotices = () => {
    const told = new Set<string>();
    refreshNotifyState();
    const announce = watchReplies();
    const warn = watchMinute();
    const stops = [
        gameEvent.listen((event) => event && notice(event, told)),
        replies.listen(announce),
        watchQueue(),
        watchOwnActs(),
        watchMembership(),
        watchTaps(),
    ];
    const tick = setInterval(() => {
        announce();
        warn();
    }, 1000);
    // The room stops looking when hidden, so there would be nothing to tell
    const poll = setInterval(() => {
        const hidden = document.visibilityState !== "visible";
        if (hidden && room.get() && notifyState.get() === "on") {
            void syncNow();
        }
    }, HIDDEN_POLL_MS);
    const wake = () => {
        refreshNotifyState();
        if (document.visibilityState === "visible") void clearNotices();
    };
    document.addEventListener("visibilitychange", wake);
    return () => {
        stops.forEach((stop) => stop());
        clearInterval(tick);
        clearInterval(poll);
        document.removeEventListener("visibilitychange", wake);
    };
};

/** A toast for what just happened in the room; tapping opens the question. */
export function EventNotices() {
    useEffect(startNotices, []);
    return null;
}
