import { persistentAtom } from "@nanostores/persistent";
import { useStore } from "@nanostores/react";
import { atom } from "nanostores";
import { useEffect } from "react";

import { CATEGORIES, categoriesOf } from "@/components/cards/categories";
import { Die } from "@/components/curses/Die";
import { BRIEF_MS, showGameToast } from "@/components/game/GameToast";
import { Line, lineMain } from "@/components/game/Line";
import { noticeToast, showNotice } from "@/components/game/NoticeToast";
import { Top } from "@/components/game/Top";
import { nearestStation } from "@/components/hider/useStationList";
import {
    BellRing,
    Check,
    CirclePause,
    Coffee,
    Flag,
    Footprints,
    Hourglass,
    MapPinOff,
    Pencil,
    PencilLine,
    Skull,
    Thermometer,
    Timer,
    Undo2,
    Users,
    X,
} from "@/components/icons";
import { panelSize, showQuestion } from "@/lib/appearance";
import { mapGeoJSON, questions, trainStations } from "@/lib/context";
import { formatDistance } from "@/lib/edition";
import { dieRoll, openedCurse, watchCurses } from "@/lib/game/curses";
import { flags } from "@/lib/game/flags";
import { hideWarningAt } from "@/lib/game/hideDeadline";
import {
    askOf,
    asks,
    curses,
    gameClock,
    gameNow,
    houseRules,
    isPhotoKey,
    ownReplies,
    queue,
    records,
    replies,
    replyOf,
    requests,
    second,
    sizeNow,
    travels,
    unasked,
    undone,
} from "@/lib/game/ledger";
import {
    type Curse,
    deadlineOf,
    type HouseRules,
    isRevealed,
    isUntimed,
    pauseAt,
    phaseOf,
    type Reply,
} from "@/lib/game/model";
import { restDues, restNews } from "@/lib/game/rests";
import { answerMinutes, localOf } from "@/lib/game/rules";
import { handPlace, noGps } from "@/lib/gps";
import { hider, hidesLocation } from "@/lib/hider";
import {
    AWAY_TOO_LONG_MS,
    awayFromSpot,
    awayFromZone,
    awayWarning,
    cameBack,
    warnedOf,
} from "@/lib/hiderController";
import { numbersOf, questionNumber } from "@/lib/numbering";
import { openPage } from "@/lib/panelPages";
import { placeMe } from "@/lib/placeMe";
import { currentAreaKey } from "@/lib/prepareArea";
import { alertVibrate, signal, unlockSound } from "@/lib/share/alerts";
import { notifyRoom } from "@/lib/share/api";
import { SHARE_API_URL } from "@/lib/share/config";
import { type GameEvent, gameEvent } from "@/lib/share/gameEvents";
import {
    locationState,
    players,
    shareLocation,
    stageOf,
} from "@/lib/share/gameRoom";
import {
    checkedEntries,
    clearNotices,
    confirmedNotice,
    correctedAnswers,
    correctionNotice,
    curseNotice,
    eventId,
    hideEndNotice,
    isStale,
    makeNotice,
    minuteWarnings,
    type Notice,
    noticeFor,
    type NoticeKind,
    notifyOn,
    notifyState,
    ownSends,
    planHideEnd,
    planMinutes,
    planRests,
    pushState,
    recordNews,
    refreshNotifyState,
    restNotice,
    revealedNews,
    showSystemNotice,
    syncPush,
    turnOnNotifications,
    undoNotice,
} from "@/lib/share/notify";
import { savePushContext } from "@/lib/share/pushContext";
import { crowdPace, room, syncNow } from "@/lib/share/roomSession";
import {
    buildPresence,
    currentFix,
    turnOnLocation,
} from "@/lib/share/seekerLocation";
import { answerText, questionTitle } from "@/lib/share/send";
import type { NotifyRequest } from "@/lib/share/types";
import { type Split, SPLIT_MS, splitOff, splitText } from "@/lib/team";
import { dropToast, keepWhile, startToastSweeper } from "@/lib/toasts";
import { RANK, topOpen } from "@/lib/topItems";
import { hasNature, preloadNature } from "@/maps/nature";
import type { Question } from "@/maps/schema";
import { METRIC_IDS, METRICS } from "@/maps/weather";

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
    const place = useStore(handPlace);
    const nowhere = useStore(noGps) && !off && !place;

    if (
        !$room ||
        enabled ||
        hidden ||
        !(off || nowhere || state === "blocked")
    ) {
        return null;
    }
    const title = off
        ? "Location off"
        : nowhere
          ? "Set your place"
          : "Location blocked";

    return (
        <>
            <Top
                id="location"
                rank={RANK.location}
                Icon={MapPinOff}
                text={title}
            />
            <Line
                id="location"
                Icon={MapPinOff}
                title={title}
                detail={
                    off
                        ? "Hiders get no endgame warning"
                        : nowhere
                          ? "You play without GPS"
                          : "The browser blocks it for this site"
                }
                action={
                    <span className="-mr-2 flex shrink-0 items-center">
                        <button
                            type="button"
                            className={lineMain}
                            onClick={() => {
                                if (off) {
                                    void turnOnLocation();
                                    return;
                                }
                                if (nowhere) return placeMe();
                                openPage("share", "players", "half");
                                topOpen.set(false);
                            }}
                        >
                            {off
                                ? "Turn on"
                                : nowhere
                                  ? "On the map"
                                  : "How to fix"}
                        </button>
                        <button
                            type="button"
                            aria-label="Hide for 15 minutes"
                            className={`flex size-11 shrink-0 items-center justify-center rounded-md ${ring}`}
                            onClick={() => {
                                stripHidden.set(true);
                                setTimeout(
                                    () => stripHidden.set(false),
                                    HIDE_MS,
                                );
                            }}
                        >
                            <X
                                className="size-4 text-muted-foreground"
                                aria-hidden
                            />
                        </button>
                    </span>
                }
            />
        </>
    );
}

/** Sound and vibration, and the system notification when not looking. */
const tell = (notice: Notice, key: number | null) => {
    signal(notice.kind, notice.tag);
    void showSystemNotice(notice, key, { vibrate: alertVibrate.get() });
};

/** What was said already, also for the service worker and over a reload. */
const told = persistentAtom<string[]>("noticesTold", [], {
    encode: JSON.stringify,
    decode: JSON.parse,
});

/** False if it was said before. */
const tellOnce = (id: string) => {
    if (told.get().includes(id)) return false;
    told.set([...told.get().slice(-199), id]);
    return true;
};

/** "Radar 500 m, Gare Centrale": the station next to where it was asked. */
const withPlace = (question: Question) => {
    const title = questionTitle(question);
    const data = question.data as {
        lat?: number;
        lng?: number;
        latB?: number;
        lngB?: number;
    };
    const lat = data.lat ?? data.latB;
    const lng = data.lng ?? data.lngB;
    if (lat === undefined || lng === undefined) return title;
    const found = nearestStation(
        trainStations.get().map((s) => s.properties),
        { lat, lng },
    );
    const near =
        found?.name &&
        Math.hypot(
            found.lat - lat,
            (found.lng - lng) * Math.cos((lat * Math.PI) / 180),
        ) < 0.01;
    return near ? `${title}, ${found.name}` : title;
};

const curseNews = (
    { id, what }: Extract<GameEvent, { type: "curse" }>,
    told: Set<string>,
) => {
    const found = records.get()[`q:curse-${id}`] as
        | Pick<Curse, "name" | "task" | "shot">
        | undefined;
    const hiding = hider.get().enabled;
    const news =
        found &&
        curseNotice(
            what,
            found.name,
            hiding,
            found.task,
            `curse-${id}-${what}`,
        );
    const toastId = `game-curse-${id}-${what}`;
    if (!news || told.has(toastId)) return;
    if (what !== "done") told.add(toastId);
    tellOnce(news.tag);
    tell(news, null);
    // An arrival has its pop-up, and the row on top asks whether it is done
    if (what === "played" || what === "done") return;
    const title =
        found.shot?.verdict === "right"
            ? "Right guess"
            : { lifted: "Lifted", freed: "Unblocked" }[what];
    noticeToast(Skull, title, {
        detail: found.name,
        sentence: news.toast,
        toastId,
        autoClose: what === "lifted" ? BRIEF_MS : 8000,
    });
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
        id: `travel-${key}-${travel.at}`,
    });
    const id = `travel-${key}-${travel.at}`;
    if (!news || told.has(id)) return;
    // The same start goes on after the hiders rejected its end
    const again = requests
        .get()
        .some((r) => r.type === "delete" && r.short && r.at === travel.at);
    if (again) return;
    told.add(id);
    tellOnce(news.tag);
    tell(news, null);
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
    // Nothing of a held back reply before its time
    if (event.type === "answered" && reply && !isRevealed(reply, now)) return;
    const list = questions.get();
    const photo = isPhotoKey(event.key);
    const question = photo ? null : list.find((q) => q.key === event.key);
    if (!question && !ask) return;
    const id = eventId(event, ask, reply);
    const found = noticeFor(event.type, {
        hiding,
        number: questionNumber(list, event.key) || null,
        photo,
        label: question ? withPlace(question) : ask!.label,
        answer:
            question && stageOf(question) === "answered"
                ? answerText(question)
                : null,
        reply,
        minutes: ask && isUntimed(ask) ? undefined : ask?.minutes,
        id,
    });
    if (!found || told.has(id)) return;
    told.add(id);
    tellOnce(found.tag);
    // One of ours went out by itself: no sound for that
    if (event.type !== "queued") tell(found, event.key);
    showGameToast(event.type, {
        question,
        ask,
        reply,
        number: questionNumber(list, event.key),
        label: question ? withPlace(question) : undefined,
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
            dropToast(`game-submitted-${key}-${asked}`);
            dropToast(`game-minute-${key}-${asked}`);
            dropToast(`game-queued-${key}-${asked}`);
            if ("reply" in item) {
                dropToast(`game-answered-${key}-${item.reply}`);
                dropToast(`no-cards-${key}`);
                // A held back answer they never saw stays unknown
                if (!item.shown) continue;
            }
            const other = item.by === "seeker" ? hiding : !hiding;
            if (!announce || !other || gameNow() - item.at > 2 * 60_000) {
                continue;
            }
            const found = undoNotice(
                item.by,
                item.number,
                "reply" in item
                    ? `answered-${key}-${item.reply}`
                    : `submitted-${key}-${asked}`,
            );
            tell(found, key);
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

/** For the other hiders: what one of them played instead of an answer. No sound. */
const tellPlayed = (key: number, outcome: "veto" | "randomize") => {
    if (ownReplies.has(key)) return;
    const ask = askOf(key);
    const reply = replyOf(key);
    if (!ask || isStale("answered", ask, reply, gameNow())) return;
    const event = { type: "answered", key } as const;
    const id = eventId(event, ask, reply);
    if (!tellOnce(`hider-${id}`)) return;
    const question = questions.get().find((q) => q.key === key);
    const number = questionNumber(questions.get(), key);
    showGameToast("answered", {
        question,
        ask,
        reply,
        number,
        sentence: `Your team ${outcome === "veto" ? "vetoed" : "randomized"} question ${number || ""}: ${ask.label}`,
        onOpen: () => openQuestion(key),
        toastId: `game-${id}`,
    });
    keepWhile(`game-${id}`, () => stillNews(event));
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
            else if (outcome === "veto" || outcome === "randomize") {
                tellPlayed(key, outcome);
            }
        }
    };
};

/** What this phone last saw as the answers, also over a reload. */
const answersSeen = persistentAtom<Record<string, string>>(
    "answersSeen",
    {},
    { encode: JSON.stringify, decode: JSON.parse },
);

/** Entered answers which wait for the hiders. */
const enteredSeen = persistentAtom<Record<string, string>>(
    "enteredSeen",
    {},
    { encode: JSON.stringify, decode: JSON.parse },
);

const tellCorrected = ({ key, at, label }: Reply) => {
    const number = questionNumber(questions.get(), key);
    const list = questions.get();
    const question = list.find((q) => q.key === key);
    const found = correctionNotice(
        number,
        label!,
        question ? withPlace(question) : askOf(key)?.label,
        `corrected-${key}-${at}-${label}`,
    );
    if (!tellOnce(found.tag)) return;
    dropToast(`game-answered-${key}-${at}`);
    tell(found, key);
    noticeToast(PencilLine, "Answer corrected", {
        detail: number ? `Question ${number}: ${label}` : label,
        sentence: found.toast,
        onOpen: () => openQuestion(key),
        toastId: `corrected-${key}-${at}-${label}`,
        autoClose: 12_000,
    });
};

/** What the hiders say about an answer the seekers typed in. */
const watchEntered = () => {
    const { next, confirmed, corrected } = checkedEntries(
        records.get(),
        enteredSeen.get(),
        gameNow(),
    );
    if (JSON.stringify(next) !== JSON.stringify(enteredSeen.get())) {
        enteredSeen.set(next);
    }
    if (hider.get().enabled) return;
    for (const reply of confirmed) {
        const found = confirmedNotice(
            questionNumber(questions.get(), reply.key) || undefined,
            reply,
        );
        if (!tellOnce(found.tag)) continue;
        tell(found, reply.key);
        noticeToast(Check, "Confirmed", {
            detail: reply.label,
            sentence: found.toast,
            onOpen: () => openQuestion(reply.key),
            toastId: found.tag,
            autoClose: BRIEF_MS,
        });
    }
    corrected.forEach(tellCorrected);
};

/** An answer the seekers have already used is another one now. */
const watchCorrections = () => {
    // First, as it tells these apart
    watchEntered();
    const { next, news } = correctedAnswers(
        replies.get(),
        answersSeen.get(),
        gameNow(),
    );
    if (JSON.stringify(next) !== JSON.stringify(answersSeen.get())) {
        answersSeen.set(next);
    }
    if (hider.get().enabled) return;
    news.forEach(tellCorrected);
};

/** Hiding without a room: also when the time is up, each question once. */
const watchLimit = () => {
    const clock = gameClock.get();
    if (!clock || clock.foundAt !== null) return;
    const now = gameNow();
    for (const ask of asks.get()) {
        const over = now - deadlineOf(ask, clock);
        if (!ask.at || replyOf(ask.key) || !(over >= 0 && over < 60_000)) {
            continue;
        }
        const id = `limit-${ask.key}-${ask.at}`;
        if (!tellOnce(id)) continue;
        const number = questionNumber(questions.get(), ask.key);
        const detail = number ? `Question ${number}: ${ask.label}` : ask.label;
        tell(makeNotice("Time is up", detail, id, "warning"), ask.key);
        noticeToast(Timer, "Time is up", {
            detail,
            onOpen: () => openQuestion(ask.key),
            toastId: id,
            autoClose: 12_000,
        });
    }
};

const watchMinute = () => {
    const warned = new Set<string>();
    return () => {
        if (!hider.get().enabled) return;
        if (!room.get()) watchLimit();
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

/** Requests, entered answers, traps and the clock, from the other phones. */
const watchRecords = () => {
    const look = () => {
        const session = room.get();
        if (!session) return;
        const news = recordNews(
            session.state.records,
            {
                clientId: session.clientId,
                role: hider.get().enabled ? "hider" : "seeker",
                now: gameNow(),
            },
            (key) => {
                const question = questions.get().find((q) => q.key === key);
                return question
                    ? withPlace(question)
                    : (askOf(key)?.label ?? "");
            },
        );
        for (const found of news) {
            if (!tellOnce(found.tag)) continue;
            tell(found, null);
            // `Requests.tsx` says how those ended; the clock has its screens
            if (/-(agreed|declined)$|^jetlag-(round|found)-/.test(found.tag)) {
                continue;
            }
            const entered = /^jetlag-entered-(.+)-\d+$/.exec(found.tag)?.[1];
            const curseId = /^jetlag-curse-(.+)-\w+$/.exec(found.tag)?.[1];
            const [Icon, title] =
                entered !== undefined
                    ? [Pencil, "Answer entered"]
                    : found.tag.startsWith("jetlag-trap-")
                      ? [Hourglass, "Time trap"]
                      : found.tag.startsWith("jetlag-flag-")
                        ? [Flag, found.title]
                        : /^jetlag-(pause|cut)-/.test(found.tag)
                          ? [CirclePause, found.title]
                          : curseId
                            ? [Skull, found.title]
                            : [
                                  BellRing,
                                  /^jetlag-request-/.test(found.tag)
                                      ? found.title
                                      : "Request",
                              ];
            noticeToast(Icon, title, {
                // What it is about is in the body for some, else in the title
                detail: entered !== undefined ? found.title : found.body,
                sentence: found.toast,
                onOpen:
                    entered === undefined
                        ? curseId
                            ? () => openedCurse.set(curseId)
                            : undefined
                        : () => openQuestion(Number(entered)),
                toastId: found.tag,
                autoClose: 8000,
            });
        }
    };
    look();
    const stops = [
        room.listen(look),
        // The last minute to guess comes without a change
        second.listen(() => {
            const open = curses.get().some((c) => c.shot && !c.shot.guess);
            // Also what is told along with an answer held back until now
            const now = gameNow();
            const due = flags.get().some((f) => Math.abs(now - f.at) < 2000);
            if (open || due) look();
        }),
    ];
    return () => stops.forEach((stop) => stop());
};

/** Without a room nobody is told. */
const awayDetail = () =>
    room.get()
        ? `Go back within ${AWAY_TOO_LONG_MS / 60_000} min, or the seekers are told`
        : "Go back";

/** The endgame, and pushes which arrive while the page is still alive. */
const watchSignals = () => {
    const onMessage = ({ data }: MessageEvent) => {
        if (data?.type !== "jetlag-sound") return;
        signal(data.kind as NoticeKind, data.tag, { fromPush: true });
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    // Its system notification is `hiderController.ts`'s
    const stop = hider.listen((value, old) => {
        const at = value.endgameToldAt;
        if (at && old && at !== old.endgameToldAt) signal("warning");
    });
    // The line on top says it for as long as it lasts, or a toast while the
    // location is hidden; `Reminders.tsx` has the pop-up
    const stopWarned = warnedOf.listen((warning) => {
        if (!warning) return;
        signal("warning");
        if (!hidesLocation.get()) return;
        const spot = warning.of === "spot";
        noticeToast(
            Footprints,
            spot ? "You left your spot" : "You left your hiding zone",
            {
                detail: awayDetail(),
                tone: "warn",
                toastId: spot ? "left-spot" : "left-zone",
                autoClose: 15_000,
            },
        );
    });
    const stopBack = awayFromSpot.listen((away) => {
        if (away === 0) dropToast("left-spot");
    });
    const stopZone = awayFromZone.listen((away) => {
        if (away === 0) dropToast("left-zone");
    });
    const stopTold = awayWarning.listen((now, before) => {
        const sent = now?.sentAt;
        if (sent && !before?.sentAt) {
            signal("warning");
            dropToast("left-spot");
            dropToast("left-zone");
            noticeToast(Footprints, "The seekers were told", {
                detail: "That you may have moved, not where",
                tone: "warn",
                toastId: "away-told",
                autoClose: 15_000,
            });
        } else if (!now) dropToast("away-told");
    });
    // Else the line on top is gone, which says enough
    const stopCame = cameBack.listen((warning) => {
        if (!warning?.sentAt) return;
        noticeToast(Check, "You are back in place", {
            detail: "The seekers were told that you may have moved",
            toastId: "away-back",
        });
    });
    return () => {
        stop();
        stopTold();
        stopCame();
        stopWarned();
        stopBack();
        stopZone();
        navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
};

/** Asks once in each room, as nobody looks for the setting. */
const prompted = persistentAtom<string>("notifyPrompted", "");

const watchPrompt = () => {
    const look = () => {
        const id = room.get()?.id;
        if (!id || notifyState.get() !== "off" || prompted.get() === id) return;
        prompted.set(id);
        noticeToast(BellRing, "Turn on notifications", {
            detail: "Tap here to be told of news",
            onOpen: () => void turnOnNotifications(),
            toastId: "notify-prompt",
            autoClose: 20_000,
        });
    };
    look();
    const stops = [room.listen(look), notifyState.listen(look)];
    return () => stops.forEach((stop) => stop());
};

/** Of the regional questions which can be asked, for the service worker. */
const regionalNames = (rules: HouseRules) =>
    (["tentacles", "matching", "measuring"] as const).flatMap((type) =>
        categoriesOf(type, rules)
            .filter((c) => localOf(c.value) !== undefined)
            .map((c) => [
                `${type}:${c.value}`,
                type === "tentacles" ? c.name : c.line,
            ]),
    );

/** Keeps what the service worker needs for a closed app. */
const watchPushContext = () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
        clearTimeout(timer);
        timer = undefined;
        const session = room.get();
        if (!session || notifyState.get() !== "on") {
            void savePushContext(null).catch(() => {});
            return;
        }
        const { enabled } = hider.get();
        const role = enabled ? ("hider" as const) : ("seeker" as const);
        const list = questions.get();
        const rules = houseRules.get();
        const size = sizeNow.get();
        const types = [
            "radius",
            "thermometer",
            "tentacles",
            "matching",
            "measuring",
            "weather",
        ] as const;
        void savePushContext({
            server: SHARE_API_URL,
            room: session.id,
            key: session.key,
            clientId: session.clientId,
            role,
            presence: buildPresence(
                session.name,
                enabled,
                shareLocation.get(),
                currentFix(),
                session.state.clockOffset,
            ),
            offset: session.state.clockOffset ?? 0,
            titles: Object.fromEntries(list.map((q) => [q.key, withPlace(q)])),
            numbers: Object.fromEntries(numbersOf(list)),
            names: Object.fromEntries(
                Object.entries(CATEGORIES)
                    .flatMap(([type, all]) =>
                        all.map((c) => [`${type}:${c.value}`, c.line]),
                    )
                    .concat(
                        regionalNames(rules),
                        METRIC_IDS.map((id) => [
                            `weather:${id}`,
                            METRICS[id].name,
                        ]),
                    ),
            ),
            noTimer: !!rules.noTimer,
            minutes: Object.fromEntries(
                types.map((type) => [
                    type,
                    answerMinutes(type, size, { minutes: rules.minutes }),
                ]),
            ),
            answers: answersSeen.get(),
            entered: enteredSeen.get(),
            told: told.get(),
            station: enabled && !!hider.get().station,
            vibrate: alertVibrate.get(),
            rests: (gameClock.get()?.pauses ?? []).flatMap((p) =>
                p.planned && p.to !== null
                    ? [{ from: p.from, to: p.to, id: p.id! }]
                    : [],
            ),
        }).catch(() => {});
    };
    // Not on every fix of the location
    const later = () => {
        timer ??= setTimeout(save, 2000);
    };
    const stops = [
        room.listen((next, old) => (next?.id !== old?.id ? save() : later())),
        hider.listen(later),
        notifyState.listen(later),
        told.listen(later),
        alertVibrate.listen(later),
        enteredSeen.listen(later),
        gameClock.listen(later),
    ];
    // The last chance before the phone is locked
    const onHide = () => {
        if (document.visibilityState === "hidden") save();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
        clearTimeout(timer);
        stops.forEach((stop) => stop());
        document.removeEventListener("visibilitychange", onHide);
    };
};

/** Retried, as a lost one is a phone which stays silent. */
const sendNotify = (id: string, body: NotifyRequest, tries = 0) =>
    notifyRoom(id, body).catch((error) => {
        const { status } = error as { status?: number };
        if (tries >= 3 || [400, 404, 501].includes(status!)) return;
        setTimeout(
            () => void sendNotify(id, body, tries + 1),
            3500 * (tries + 1),
        );
    });

/** What waits at the server for "1 minute left", by question key. */
const minutePushes = persistentAtom<Record<string, number>>(
    "minutePushes",
    {},
    { encode: JSON.stringify, decode: JSON.parse },
);

const watchLastMinute = () => {
    const session = room.get();
    if (!session || hider.get().enabled || pushState.get() === "none") return;
    const replied = new Set(replies.get().map((r) => r.key));
    const { records } = session.state;
    const open = asks
        .get()
        .filter((ask) => !replied.has(ask.key))
        .map((ask) => ({
            key: ask.key,
            deadline: deadlineOf(ask, gameClock.get()),
            mine:
                (records[`q:ask-${ask.key}`] ?? records[`q:${ask.key}`])
                    ?.clientId === session.clientId,
        }));
    const { next, send } = planMinutes(minutePushes.get(), open, {
        clientId: session.clientId,
        now: gameNow(),
    });
    if (JSON.stringify(next) !== JSON.stringify(minutePushes.get())) {
        minutePushes.set(next);
    }
    for (const body of send) void sendNotify(session.id, body);
};

const restPushes = persistentAtom<Record<string, number>>(
    "restPushes",
    {},
    { encode: JSON.stringify, decode: JSON.parse },
);

/** Before a planned rest starts or ends: here, and through the server. */
const watchRests = () => {
    const clock = gameClock.get();
    const now = gameNow();
    for (const news of restNews(clock, now)) {
        const found = restNotice(news);
        if (!tellOnce(found.tag)) continue;
        tell(found, null);
        noticeToast(Coffee, found.title, {
            detail: found.body,
            toastId: found.tag,
            autoClose: 8000,
        });
    }
    const session = room.get();
    if (!session || pushState.get() === "none") return;
    const { next, send } = planRests(restPushes.get(), restDues(clock, now), {
        clientId: session.clientId,
        now,
    });
    if (JSON.stringify(next) !== JSON.stringify(restPushes.get())) {
        restPushes.set(next);
    }
    for (const body of send) void sendNotify(session.id, body);
};

const hidePushes = persistentAtom<Record<string, number>>(
    "hidePushes",
    {},
    { encode: JSON.stringify, decode: JSON.parse },
);
/** The next one here, told once its time has come. */
let hideDue: { at: number; minutes: number } | null = null;

/** 5 min before the hiding time ends: here, and through the server. */
const watchHideEnd = () => {
    const session = room.get();
    const { enabled, station } = hider.get();
    const now = gameNow();
    const next =
        session && enabled ? hideWarningAt(gameClock.get(), now) : null;
    if (hideDue && !next && session && enabled) {
        const { at, minutes } = hideDue;
        const found = hideEndNotice(!!station, minutes, at);
        // Not when the time was changed; `Reminders.tsx` shows the rest
        if (now >= at && now - at < 60_000 && tellOnce(found.tag)) {
            tell(found, null);
        }
    }
    hideDue = next;
    if (!session || pushState.get() === "none") return;
    const { next: waits, send } = planHideEnd(
        hidePushes.get(),
        next?.at ?? null,
        { clientId: session.clientId, now },
    );
    if (JSON.stringify(waits) !== JSON.stringify(hidePushes.get())) {
        hidePushes.set(waits);
    }
    for (const body of send) void sendNotify(session.id, body);
};

/** Tells the server to notify the others once it has what this phone did. */
const watchOwnActs = () => {
    const told = new Set<string>();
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
        for (const body of due) void sendNotify(session.id, body);
    });
};

/** Since when the seekers are apart. */
let apartSince: number | null = null;
/** Set once they have been apart for a while, until they are together again. */
const teamSplit = atom<Split | null>(null);

/** The seekers are one team: tells them when some have been away for a while. */
const watchTeam = () => {
    const clock = gameClock.get();
    const now = gameNow();
    const seeking =
        !!room.get() &&
        !hider.get().enabled &&
        !!clock &&
        phaseOf(clock, now) === "seeking" &&
        !pauseAt(clock, now);
    const split = seeking ? splitOff(players.get(), now) : null;
    if (!split) {
        apartSince = null;
        if (teamSplit.get()) teamSplit.set(null);
        return;
    }
    apartSince ??= now;
    if (now - apartSince < SPLIT_MS) return;
    if (!teamSplit.get()) signal("warning");
    if (JSON.stringify(split) !== JSON.stringify(teamSplit.get())) {
        teamSplit.set(split);
    }
};

/** For seekers, for as long as their team is apart. */
export function TeamStrip() {
    const split = useStore(teamSplit);
    if (!split) return null;
    return (
        <>
            <Top
                id="split"
                rank={RANK.split}
                Icon={Users}
                text="Team is split up"
                tone="warn"
            />
            <Line
                id="split"
                Icon={Users}
                title="Your team is split up"
                detail={`${splitText(split)}. Seekers stay together`}
            />
        </>
    );
}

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
    // Also after being offline, a failed try or a subscription which ran out
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", retry);
    update();
    return () => {
        stops.forEach((stop) => stop());
        window.removeEventListener("online", retry);
        document.removeEventListener("visibilitychange", retry);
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
        watchRecords(),
        watchPushContext(),
        watchPrompt(),
        watchSignals(),
        unlockSound(),
        startToastSweeper(),
    ];
    const tick = setInterval(() => {
        announce();
        watchCorrections();
        warn();
        watchLastMinute();
        watchRests();
        watchHideEnd();
        watchTeam();
    }, 1000);
    // The room stops looking when hidden, so there would be nothing to tell
    let looked = 0;
    const poll = setInterval(() => {
        const hidden = document.visibilityState !== "visible";
        if (!hidden || !room.get() || notifyState.get() !== "on") return;
        if (Date.now() - looked < HIDDEN_POLL_MS * crowdPace() - 1000) return;
        looked = Date.now();
        void syncNow();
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

/** The map data of the expert questions, for both sides before they need it. */
function useNatureData() {
    const rules = useStore(houseRules);
    const wanted = hasNature(rules);
    const area = useStore(currentAreaKey);
    const loaded = !!useStore(mapGeoJSON);
    const playing = !!useStore(room);
    useEffect(() => {
        if (wanted && playing) void preloadNature(rules);
    }, [wanted, rules, area, loaded, playing]);
}

/** A toast for what just happened in the room; tapping opens the question. */
export function EventNotices() {
    useNatureData();
    useEffect(startNotices, []);
    return null;
}
