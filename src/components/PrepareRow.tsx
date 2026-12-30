/** Loading map data ahead: one row, the same wherever the area is shown. */
import { useStore } from "@nanostores/react";
import { CloudDownload, LoaderCircle, TriangleAlert } from "lucide-react";

import { actionClass } from "@/components/hider/styles";
import { Row } from "@/components/tabs/parts";
import {
    cancelPrepare,
    currentAreaKey,
    missingAhead,
    prepareArea,
    preparedArea,
    prepareRun,
} from "@/lib/prepareArea";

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
            action: "Cancel",
            act: cancelPrepare,
        };
    if (failures)
        return {
            state: "failed" as const,
            text: "Some of it could not be loaded",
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
        text: "Not prepared yet. Makes questions fast, also with a bad signal.",
        action: "Prepare",
        act: () => void prepareArea(),
    };
};

export const PrepareRow = ({ details }: { details?: boolean }) => {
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
                    {details &&
                        messages?.map((message) => (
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
