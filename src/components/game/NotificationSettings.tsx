import { useStore } from "@nanostores/react";
import { Bell, BellOff } from "lucide-react";
import { useEffect } from "react";
import { toast } from "react-toastify";

import { actionClass } from "@/components/hider/styles";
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
export const NotificationSettings = () => {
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
    const Icon = on ? Bell : BellOff;

    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center gap-3">
                <Icon aria-hidden className="size-5 shrink-0" />
                <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold">
                        Notify me{on ? ": on" : ""}
                    </p>
                    <Note>
                        {hiding
                            ? "New questions and when 1 minute is left."
                            : "Answers and your waiting question."}
                    </Note>
                </div>
                {(on || state === "off") && (
                    <button
                        type="button"
                        className={`${actionClass} shrink-0`}
                        onClick={() =>
                            on
                                ? turnOffNotifications()
                                : void turnOnNotifications()
                        }
                    >
                        {on ? "Turn off" : "Turn on"}
                    </button>
                )}
            </div>
            {state === "unsupported" && (
                <Note>This browser cannot show notifications.</Note>
            )}
            {state === "install" && (
                <Note>
                    On iPhone, first use Share, then &quot;Add to Home Screen&quot;, and
                    open the app from there.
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
            {on && (
                <button
                    type="button"
                    className={`${actionClass} self-start`}
                    onClick={() => void test()}
                >
                    Send a test
                </button>
            )}
        </div>
    );
};
