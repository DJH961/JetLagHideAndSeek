import { useStore } from "@nanostores/react";
import { ChevronDown, MapPinOff, X } from "lucide-react";
import { atom } from "nanostores";
import { useEffect } from "react";
import { toast } from "react-toastify";

import { panel, panelSize, showQuestion } from "@/lib/appearance";
import { questions } from "@/lib/context";
import { formatDistance } from "@/lib/edition";
import { hider } from "@/lib/hider";
import { endgame } from "@/lib/share/endgame";
import { gameEvent } from "@/lib/share/gameEvents";
import { locationState } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { turnOnLocation } from "@/lib/share/seekerLocation";
import { answerText, questionTitle } from "@/lib/share/send";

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

/** A toast for what just happened in the room; tapping opens the question. */
export function EventNotices() {
    useEffect(
        () =>
            gameEvent.listen((event) => {
                if (!event) return;
                const hiding = hider.get().enabled;
                if (hiding !== (event.type === "submitted")) return;
                const list = questions.get();
                const index = list.findIndex((q) => q.key === event.key);
                if (index < 0) return;
                const question = list[index];
                const text = hiding
                    ? `New question ${index + 1}: ${questionTitle(question)}`
                    : `Question ${index + 1} answered: ${answerText(question)}`;
                navigator.vibrate?.(200);
                toast(
                    <button
                        type="button"
                        className={`min-h-11 w-full text-left text-[15px] font-semibold ${ring}`}
                        onClick={() => {
                            panelSize.set("half");
                            showQuestion(event.key, "questions");
                        }}
                    >
                        {text}
                    </button>,
                    {
                        toastId: `game-${event.type}-${event.key}`,
                        autoClose: 8000,
                    },
                );
            }),
        [],
    );
    return null;
}
