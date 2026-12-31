/** A new version of the app: a line to tap, and which one this phone has. */
import { useStore } from "@nanostores/react";
import { useEffect, useState } from "react";

import { noticeToast } from "@/components/game/NoticeToast";
import { actionClass } from "@/components/hider/styles";
import { RefreshCw } from "@/components/icons";
import { builtAt, checkForUpdate, updateReady } from "@/lib/appUpdate";

const reload = () => location.reload();

export const UpdateNotice = () => {
    const ready = useStore(updateReady);
    useEffect(() => {
        if (!ready) return;
        noticeToast(RefreshCw, "New version", {
            detail: "Tap to reload the app",
            onOpen: reload,
            toastId: "app-update",
            autoClose: false,
        });
    }, [ready]);
    return null;
};

const madeAt = () =>
    new Date(builtAt).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
    });

/** In the settings, to compare phones. */
export const AppVersion = () => {
    const ready = useStore(updateReady);
    const [state, setState] = useState<"" | "busy" | "done" | "failed">("");
    if (!builtAt) return null;
    return (
        <div className="flex items-center justify-between gap-2 px-4 py-2">
            <p className="min-w-0 text-[15px]" role="status">
                Version of {madeAt()}
                <span className="block text-[13px] text-muted-foreground">
                    {ready
                        ? "A newer one is ready"
                        : {
                              "": "Should be the same on every phone",
                              busy: "Looking…",
                              done: "A newer one shows up here once loaded",
                              failed: "Could not look for an update",
                          }[state]}
                </span>
            </p>
            <button
                type="button"
                className={`${actionClass} shrink-0`}
                disabled={state === "busy"}
                onClick={async () => {
                    if (ready) return reload();
                    setState("busy");
                    setState((await checkForUpdate()) ? "done" : "failed");
                }}
            >
                {ready ? "Reload" : "Update"}
            </button>
        </div>
    );
};
