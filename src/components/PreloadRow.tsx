/** Preloading map data: a row in the Game tab, and one line where areas are chosen. */
import { useStore } from "@nanostores/react";

import { actionClass } from "@/components/hider/styles";
import { CloudDownload, LoaderCircle, TriangleAlert } from "@/components/icons";
import { Row } from "@/components/tabs/parts";
import {
    cancelPrepare,
    currentAreaKey,
    missingAhead,
    prepareArea,
    preparedArea,
    prepareRun,
} from "@/lib/prepareArea";
import { room } from "@/lib/share/roomSession";

const dayText = (at: number) =>
    new Date(at).toLocaleDateString("en-US", {
        day: "numeric",
        month: "short",
    });

/** State and action in words, for the area as it is now. */
export const usePreload = () => {
    const key = useStore(currentAreaKey);
    const prepared = useStore(preparedArea);
    const latest = useStore(prepareRun);
    const missing = useStore(missingAhead);
    const inRoom = !!useStore(room);
    // What was loaded for another area says nothing about this one
    const run = latest?.key === key ? latest : null;
    const failures = run?.failures;
    if (run?.state === "loading")
        return {
            state: "loading" as const,
            inRoom,
            text: `Loading ${run.percent}%: ${run.progress}`,
            short: `Preloading map data, ${run.percent}%`,
            action: "Stop",
            act: cancelPrepare,
        };
    if (failures)
        return {
            state: "failed" as const,
            inRoom,
            text: "Part of it is missing",
            short: "Part of the map data is missing",
            messages: failures.messages,
            action: "Try again",
            act: () => void prepareArea(failures),
        };
    if (prepared?.key === key) {
        const part = missing === key;
        return {
            state: "ready" as const,
            inRoom,
            text: `Loaded on ${dayText(prepared.at)}${part ? ", but part of it is missing" : ""}`,
            action: part ? "Try again" : "Load again",
            act: () => void prepareArea(),
        };
    }
    const stopped = run?.state === "cancelled";
    return {
        state: "none" as const,
        inRoom,
        short: "Map data not preloaded",
        text:
            inRoom && !stopped
                ? "Loads by itself while you are in this room."
                : stopped
                  ? "Stopped. Each question now loads its own data and needs a signal."
                  : "Optional. Without it, each question loads its own data and needs a signal.",
        action: inRoom && !stopped ? "Load now" : "Preload",
        act: () => void prepareArea(),
    };
};

export const PreloadRow = () => {
    const { state, text, messages, action, act } = usePreload();
    return (
        <Row
            lead={
                state === "loading" ? (
                    <LoaderCircle
                        aria-hidden
                        className="size-5 shrink-0 animate-spin motion-reduce:animate-none"
                    />
                ) : state === "failed" ? (
                    <TriangleAlert
                        aria-hidden
                        className="size-5 shrink-0 text-destructive"
                    />
                ) : (
                    <CloudDownload aria-hidden className="size-5 shrink-0" />
                )
            }
            title="Preload map data"
            hint={
                <>
                    <span role="status" className="block text-balance">
                        {text}
                    </span>
                    {messages?.map((message) => (
                        <span
                            key={message}
                            className="block text-balance break-words"
                        >
                            {message}
                        </span>
                    ))}
                </>
            }
            end={
                <button
                    type="button"
                    aria-label={`${action}: map data`}
                    className={`${actionClass} -mr-2`}
                    onClick={act}
                >
                    {action}
                </button>
            }
        />
    );
};

/** Only what is worth knowing, in the list where the area is chosen. */
export const PreloadLine = () => {
    const { state, inRoom, short, action, act } = usePreload();
    // In a room it loads by itself
    if (!short || (state === "none" && inRoom)) return null;
    return (
        <div className="flex min-h-11 items-center gap-2 pl-3 pr-1 text-[13px] text-muted-foreground">
            <span className="min-w-0 flex-1 tabular-nums">{short}</span>
            <button
                type="button"
                aria-label={`${action}: map data`}
                className="min-h-11 shrink-0 rounded-md px-2 font-semibold text-foreground underline underline-offset-4 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                onClick={act}
            >
                {action}
            </button>
        </div>
    );
};
