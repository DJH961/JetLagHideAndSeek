import { useStore } from "@nanostores/react";

import { Button } from "@/components/ui/button";
import {
    cancelPrepare,
    currentAreaKey,
    missingAhead,
    prepareArea,
    preparedArea,
    prepareRun,
} from "@/lib/prepareArea";

/** A settings row: whether the game area is downloaded, and the action. */
export const PrepareAreaButton = () => {
    const $key = useStore(currentAreaKey);
    const $prepared = useStore(preparedArea);
    const $run = useStore(prepareRun);
    const $missing = useStore(missingAhead);

    const loading = $run?.state === "loading";
    // A result for another area or other station settings no longer applies
    const run = $run && ($run.key === $key || loading) ? $run : null;
    const failures = run?.failures;
    const isPrepared = $prepared?.key === $key;

    const status = loading
        ? run?.progress
        : failures
          ? "Some downloads failed"
          : isPrepared
            ? $missing === $key
                ? "Ready, some maps still missing"
                : "Ready"
            : "Not prepared";

    return (
        <div className="py-2">
            <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-[15px]">Prepare game area</p>
                    <p
                        role="status"
                        className="break-words text-[13px] text-muted-foreground"
                    >
                        <span
                            className={
                                failures
                                    ? "text-destructive"
                                    : "font-semibold text-foreground"
                            }
                        >
                            {status}
                        </span>
                        {!loading && !isPrepared && !failures
                            ? " · places and stations for faster answers"
                            : ""}
                    </p>
                </div>
                <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    onClick={
                        loading
                            ? cancelPrepare
                            : () => prepareArea(failures ?? undefined)
                    }
                >
                    {loading
                        ? "Cancel"
                        : failures
                          ? "Retry"
                          : isPrepared
                            ? "Again"
                            : "Prepare"}
                </Button>
            </div>
            {!loading &&
                failures?.messages.map((message) => (
                    <p
                        key={message}
                        className="break-words text-[13px] text-destructive"
                    >
                        {message}
                    </p>
                ))}
        </div>
    );
};
