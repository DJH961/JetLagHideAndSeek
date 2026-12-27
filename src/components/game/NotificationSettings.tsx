import { useStore } from "@nanostores/react";
import { useEffect } from "react";
import { toast } from "react-toastify";

import { actionClass } from "@/components/hider/styles";
import { Switch } from "@/components/settingsParts";
import { Note } from "@/components/share/parts";
import { hider } from "@/lib/hider";
import {
    findPush,
    notifyState,
    pushState,
    refreshNotifyState,
    sendTestNotice,
    turnOffNotifications,
    turnOnNotifications,
} from "@/lib/share/notify";
import { room } from "@/lib/share/roomSession";

const test = async () => {
    if (!(await sendTestNotice())) {
        toast.error("Could not show a notification on this phone");
    }
};

/** Turns phone notifications on, for the settings and the Room panel. */
export const NotificationSettings = ({
    compact = false,
}: {
    /** One line while all is well, for the Room panel. */
    compact?: boolean;
}) => {
    const state = useStore(notifyState);
    const push = useStore(pushState);
    const hiding = useStore(hider).enabled;
    const inRoom = !!useStore(room);

    useEffect(() => {
        refreshNotifyState();
        void findPush();
        // The permission may be changed in the phone's settings
        window.addEventListener("focus", refreshNotifyState);
        return () => window.removeEventListener("focus", refreshNotifyState);
    }, []);

    const on = state === "on";

    const tester = on && (
        <button
            type="button"
            className={`${actionClass} ${compact ? "shrink-0" : "self-start"}`}
            onClick={() => void test()}
        >
            {compact ? "Test" : "Send a test"}
        </button>
    );

    return (
        <div className={compact ? "flex flex-col" : "flex flex-col gap-2"}>
            <div
                className={
                    compact
                        ? "flex items-center gap-3 [&>[role=switch]]:min-h-11 [&>[role=switch]]:flex-1"
                        : undefined
                }
            >
                <Switch
                    label="Notify me"
                    hint={
                        compact
                            ? undefined
                            : hiding
                              ? "New questions, and when 1 minute is left."
                              : "Answers, and when your waiting question is sent."
                    }
                    checked={on}
                    onChange={(next) =>
                        next
                            ? void turnOnNotifications()
                            : turnOffNotifications()
                    }
                />
                {compact && tester}
            </div>
            {state === "unsupported" && (
                <Note>This browser cannot show notifications.</Note>
            )}
            {state === "install" && (
                <Note>
                    On iPhone, first use Share, then &quot;Add to Home
                    Screen&quot;, and open the app from there.
                </Note>
            )}
            {state === "blocked" && (
                <Note>
                    Blocked. Allow notifications for this site in the browser or
                    phone settings.
                </Note>
            )}
            {on && !inRoom && <Note>They start once you are in a room.</Note>}
            {on && push === "none" && (
                <Note>Works while the app is open in the background.</Note>
            )}
            {!compact && tester}
        </div>
    );
};
