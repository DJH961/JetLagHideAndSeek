import { persistentAtom } from "@nanostores/persistent";
import { useStore } from "@nanostores/react";
import {
    MapPinOff,
    PencilLine,
    Sparkles,
    Thermometer,
    Undo2,
    X,
} from "lucide-react";
import { atom } from "nanostores";
import { useEffect } from "react";
import { toast } from "react-toastify";

import { Die } from "@/components/curses/Die";
import { BRIEF_MS, showGameToast } from "@/components/game/GameToast";
import { noticeToast, showNotice } from "@/components/game/NoticeToast";
import { panel, panelSize, showQuestion } from "@/lib/appearance";
import { questions } from "@/lib/context";
import { formatDistance } from "@/lib/edition";
import { dieRoll, openedCurse, unlifted, watchCurses } from "@/lib/game/curses";
import {
    askOf,
    asks,
    gameClock,
    gameNow,
    isPhotoKey,
    queue,
    records,
    replies,
    replyOf,
    travels,
    unasked,
    undone,
} from "@/lib/game/ledger";
import { deadlineOf } from "@/lib/game/model";
import { hider } from "@/lib/hider";
import { questionNumber } from "@/lib/numbering";
import { notifyRoom } from "@/lib/share/api";
import { type GameEvent, gameEvent } from "@/lib/share/gameEvents";
import { locationState, stageOf } from "@/lib/share/gameRoom";
import {
    clearNotices,
    correctedAnswers,
    correctionNotice,
    curseNotice,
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
    undoNotice,
} from "@/lib/share/notify";
import { room, syncNow } from "@/lib/share/roomSession";
import { turnOnLocation } from "@/lib/share/seekerLocation";
import { answerText, questionTitle } from "@/lib/share/send";
import type { NotifyRequest } from "@/lib/share/types";
import { keepWhile, startToastSweeper } from "@/lib/toasts";

const ring =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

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

const curseNews = (
    { id, what }: Extract<GameEvent, { type: "curse" }>,
    told: Set<string>,
) => {
    const curse = () => unlifted(records.get()).find((c) => c.id === id);
    const found = records.get()[`q:curse-${id}`] as
        | { name: string }
        | undefined;
    const hiding = hider.get().enabled;
    const news = found && curseNotice(what, found.name, hiding);
    const toastId = `game-curse-${id}-${what}`;
    if (!news || told.has(toastId)) return;
    if (what !== "done") told.add(toastId);
    void showSystemNotice(news, null);
    navigator.vibrate?.(200);
    // An arrival has its pop-up
    if (what === "played") return;
    const title = { done: "Done?", lifted: "Lifted", freed: "Unblocked" }[what];
    noticeToast(Sparkles, title, {
        detail: found.name,
        sentence: news.toast,
        onOpen: what === "done" ? () => openedCurse.set(id) : undefined,
        toastId,
        autoClose: what === "lifted" ? BRIEF_MS : 8000,
    });
    if (what === "done") keepWhile(toastId, () => !!curse()?.doneAt);
};

const travelNews = (key: number, told: Set<string>) => {
    const travel = travels.get().find((t) => t.key === key);
    if (!travel) return;
    const label = formatDistance(travel.distance);
    const news = noticeFor("travel", {
        hiding: hider.get().enabled,
        number: null,
        label,
        answer: null,
        reply: undefined,
    });
    const id = `travel-${key}-${travel.at}`;
    if (!news || told.has(id)) return;
    told.add(id);
    void showSystemNotice(news, null);
    navigator.vibrate?.(200);
    noticeToast(Thermometer, "Thermometer started", {
        detail: `At least ${label}`,
        sentence: news.toast,
        toastId: `game-${id}`,
        autoClose: 8000,
    });
};

const notice = (event: GameEvent, told: Set<string>) => {
    if (event.type === "curse") return curseNews(event, told);
    if (event.type === "travel") return travelNews(event.key, told);
    const hiding = hider.get().enabled;
    const ask = askOf(event.key);
    const reply = replyOf(event.key);
    const now = gameNow();
    if (isStale(event.type, ask, reply, now)) return;
    const list = questions.get();
    const photo = isPhotoKey(event.key);
    const question = photo ? null : list.find((q) => q.key === event.key);
    if (!question && !ask) return;
    const found = noticeFor(event.type, {
        hiding,
        number: questionNumber(list, event.key) || null,
        photo,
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
    showGameToast(event.type, {
        question,
        ask,
        reply,
        number: questionNumber(list, event.key),
        sentence: found.toast,
        onOpen: () => openQuestion(event.key),
        toastId: `game-${id}`,
    });
    keepWhile(`game-${id}`, () => stillNews(event));
};

/** Whether the toast about `event` still says something true. */
const stillNews = (event: GameEvent) => {
    if (event.type === "curse" || event.type === "travel") return false;
    const { type, key } = event;
    const ask = askOf(key);
    const reply = replyOf(key);
    const now = gameNow();
    if (type === "minute") {
        return !reply && !!ask && deadlineOf(ask, gameClock.get()) > now;
    }
    if (type === "queued") return !reply;
    return !isStale(type, ask, reply, now);
};

const openQuestion = (key: number) => {
    panelSize.set("half");
    showQuestion(key, "questions");
};

/** What the other side took back within its few seconds. */
const watchUndos = () => {
    const seen = new Set<string>();
    const run = (announce: boolean) => {
        const hiding = hider.get().enabled;
        const list = [
            ...unasked.get().map((u) => ({ ...u, by: "seeker" as const })),
            ...undone.get().map((u) => ({ ...u, by: "hider" as const })),
        ];
        for (const item of list) {
            const { key, asked } = item;
            const id = `${item.by}-${key}-${item.at}`;
            if (seen.has(id)) continue;
            seen.add(id);
            // What it undoes is no longer news
            toast.dismiss(`game-submitted-${key}-${asked}`);
            toast.dismiss(`game-minute-${key}-${asked}`);
            toast.dismiss(`game-queued-${key}-${asked}`);
            if ("reply" in item) {
                toast.dismiss(`game-answered-${key}-${item.reply}`);
                toast.dismiss(`no-cards-${key}`);
                // A held back answer they never saw stays unknown
                if (!item.shown) continue;
            }
            const other = item.by === "seeker" ? hiding : !hiding;
            if (!announce || !other || gameNow() - item.at > 2 * 60_000) {
                continue;
            }
            const found = undoNotice(item.by, item.number);
            void showSystemNotice(found, key);
            noticeToast(Undo2, "Taken back", {
                detail: item.number ? `Question ${item.number}` : undefined,
                sentence: found.toast,
                onOpen: () => openQuestion(key),
                toastId: `game-${id}`,
                autoClose: 8000,
            });
        }
    };
    run(false);
    const stops = [
        unasked.listen(() => run(true)),
        undone.listen(() => run(true)),
    ];
    return () => stops.forEach((stop) => stop());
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

/** What this phone last saw as the answers, also over a reload. */
const answersSeen = persistentAtom<Record<string, string>>(
    "answersSeen",
    {},
    { encode: JSON.stringify, decode: JSON.parse },
);

/** An answer the seekers have already used is another one now. */
const watchCorrections = () => {
    const { next, news } = correctedAnswers(
        replies.get(),
        answersSeen.get(),
        gameNow(),
    );
    if (JSON.stringify(next) !== JSON.stringify(answersSeen.get())) {
        answersSeen.set(next);
    }
    if (hider.get().enabled) return;
    for (const { key, at, label } of news) {
        const number = questionNumber(questions.get(), key);
        const found = correctionNotice(number, label!);
        toast.dismiss(`game-answered-${key}-${at}`);
        void showSystemNotice(found, key);
        navigator.vibrate?.(200);
        noticeToast(PencilLine, "Answer corrected", {
            detail: number ? `Question ${number}: ${label}` : label,
            sentence: found.toast,
            onOpen: () => openQuestion(key),
            toastId: `corrected-${key}-${at}-${label}`,
            autoClose: 12_000,
        });
    }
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

const rollNews = (roll: NonNullable<ReturnType<typeof dieRoll.get>>) => {
    const result =
        roll.outcome === "veto"
            ? "Vetoed"
            : roll.outcome === "randomize"
              ? "Randomized"
              : "Stays";
    showNotice(
        {
            lead: <Die value={roll.value} />,
            title: result,
            detail: roll.curse.name,
            sentence: `${roll.curse.name}: the die shows ${roll.value}. ${result}.`,
            onOpen: () => openQuestion(roll.key),
        },
        {
            toastId: `roll-${roll.curse.id}-${roll.key}`,
            autoClose: roll.outcome === "randomize" ? BRIEF_MS : 8000,
        },
    );
};

const startNotices = () => {
    const told = new Set<string>();
    refreshNotifyState();
    const announce = watchReplies();
    const warn = watchMinute();
    const stops = [
        gameEvent.listen((event) => event && notice(event, told)),
        dieRoll.listen((roll) => roll && rollNews(roll)),
        watchCurses(),
        replies.listen(announce),
        watchQueue(),
        watchUndos(),
        watchOwnActs(),
        watchMembership(),
        watchTaps(),
        startToastSweeper(),
    ];
    const tick = setInterval(() => {
        announce();
        watchCorrections();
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
