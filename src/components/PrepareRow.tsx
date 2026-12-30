/** Loading map data ahead: a row on the page Set-up, and one line leading there. */
import { useStore } from "@nanostores/react";
import {
    ChevronRight,
    CloudDownload,
    LoaderCircle,
    TriangleAlert,
} from "lucide-react";

import { actionClass } from "@/components/hider/styles";
import { Row } from "@/components/tabs/parts";
import { openGameSetup } from "@/lib/gameTab";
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
    new Date(at).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
    });

/** State and action in words, for the area as it is now. */
export const usePrepared = () => {
    const key = useStore(currentAreaKey);
    const prepared = useStore(preparedArea);
    const latest = useStore(prepareRun);
    const missing = useStore(missingAhead);
    // What was loaded for another area says nothing about this one
    const run = latest?.key === key ? latest : null;
    const failures = run?.failures;
    if (run?.state === "loading")
        return {
            state: "loading" as const,
            text: `${run.percent} %, ${run.progress}`,
            short: `Preparing the game area, ${run.percent} %`,
            action: "Cancel",
            act: cancelPrepare,
        };
    if (failures)
        return {
            state: "failed" as const,
            text: "Some of it could not be loaded",
            short: "Part of the game area is not prepared",
            messages: failures.messages,
            action: "Try again",
            act: () => void prepareArea(failures),
        };
    if (prepared?.key === key)
        return {
            state: "ready" as const,
            text: `Ready, ${dayText(prepared.at)}${missing === key ? ", some maps still missing" : ""}`,
            action: "Again",
            act: () => void prepareArea(),
        };
    return {
        state: "none" as const,
        short: "Game area not prepared yet",
        text: "Not prepared yet. Makes questions fast, also with a bad signal.",
        action: "Prepare",
        act: () => void prepareArea(),
    };
};

export const PrepareRow = () => {
    const { state, text, messages, action, act } = usePrepared();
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
            title="Prepare game area"
            hint={
                <>
                    <span role="status">{text}</span>
                    {messages?.map((message) => (
                        <span key={message} className="block break-words">
                            {message}
                        </span>
                    ))}
                </>
            }
            end={
                <button
                    type="button"
                    aria-label={`${action}: prepare game area`}
                    className={`${actionClass} -mr-2`}
                    onClick={act}
                >
                    {action}
                </button>
            }
        />
    );
};

/** Only what is worth knowing, as a way to the set-up. */
export const PrepareLine = ({ onOpen }: { onOpen: () => void }) => {
    const { state, short } = usePrepared();
    const inRoom = !!useStore(room);
    // In a room it is prepared by itself
    if (!short || (state === "none" && inRoom)) return null;
    return (
        <button
            type="button"
            className="flex min-h-11 w-full items-center gap-2 border-t px-3 text-left text-[13px] text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            onClick={() => {
                onOpen();
                openGameSetup("prepare");
            }}
        >
            <span className="min-w-0 flex-1 tabular-nums">{short}</span>
            <ChevronRight aria-hidden className="size-4 shrink-0" />
        </button>
    );
};
