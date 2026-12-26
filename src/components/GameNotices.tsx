import { useStore } from "@nanostores/react";
import { MapPinOff, Siren, X } from "lucide-react";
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

/** Who the hider has said OK to; the banner stays slim for them. */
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
                {active && "ENDGAME. Seekers in your hiding zone."}
            </div>
            {active && (
                <div className="relative z-[1040] shrink-0 bg-destructive pt-[env(safe-area-inset-top)] text-destructive-foreground">
                    {expanded ? (
                        <div className="mx-auto flex max-w-2xl items-center gap-3 px-3 py-2">
                            <Siren className="size-9 shrink-0" aria-hidden />
                            <div className="min-w-0 flex-1">
                                <h2 className="text-2xl font-extrabold leading-tight">
                                    ENDGAME
                                </h2>
                                <p className="text-[15px] font-semibold leading-tight">
                                    Seekers in your hiding zone
                                </p>
                                <ul className="max-h-24 overflow-y-auto break-words text-[15px] tabular-nums">
                                    {inside.map((s) => (
                                        <li key={s.clientId}>
                                            {s.name} {distanceText(s.metres)}{" "}
                                            from your station
                                        </li>
                                    ))}
                                </ul>
                            </div>
                            <button
                                type="button"
                                className={`min-h-11 min-w-11 shrink-0 rounded-md border-2 border-current px-3 text-base font-bold ${ring}`}
                                onClick={() =>
                                    acknowledged.set(
                                        inside.map((s) => s.clientId),
                                    )
                                }
                            >
                                OK
                            </button>
                        </div>
                    ) : (
                        <button
                            type="button"
                            aria-expanded={false}
                            className={`flex min-h-11 w-full items-center justify-center gap-2 px-3 text-[13px] font-bold ${ring}`}
                            onClick={() => acknowledged.set([])}
                        >
                            <Siren className="size-4 shrink-0" aria-hidden />
                            ENDGAME: seekers in your zone
                        </button>
                    )}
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
            className="pointer-events-auto flex w-full items-center gap-2 rounded-md border border-input bg-card py-1 pl-3 pr-1 text-card-foreground shadow"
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
