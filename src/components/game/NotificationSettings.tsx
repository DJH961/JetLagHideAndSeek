import { useStore } from "@nanostores/react";
import { useEffect } from "react";
import { toast } from "react-toastify";

import { actionClass } from "@/components/hider/styles";
import { Switch } from "@/components/settingsParts";
import { Note } from "@/components/share/parts";
import { hider } from "@/lib/hider";
import {
    alertSound,
    alertVibrate,
    signal,
    soundFile,
} from "@/lib/share/alerts";
import {
    findPush,
    isIos,
    makeNotice,
    notifyState,
    pushState,
    refreshNotifyState,
    showSystemNotice,
    turnOffNotifications,
    turnOnNotifications,
} from "@/lib/share/notify";
import { testPush } from "@/lib/share/pushContext";
import { room } from "@/lib/share/roomSession";

/** The sound here, and a real push where there is one. */
const test = async () => {
    signal("question");
    const session = room.get();
    if (session && pushState.get() === "push") {
        const role = hider.get().enabled ? "hider" : "seeker";
        if (await testPush(session, role).catch(() => false)) {
            toast.info("Lock your phone now, it comes in 10 s");
            return;
        }
    }
    const notice = makeNotice(
        "Test",
        "Notifications work",
        `test-${Date.now()}`,
        "question",
    );
    if (!(await showSystemNotice(notice, null, { force: true }))) {
        toast.error("Could not show a notification on this phone");
    }
};

/** To be picked as the phone's sound for this app's notifications. */
const saveSound = async () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(await soundFile());
    link.download = "hide-and-seek.wav";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
};

/** Turns phone notifications on. */
export const NotificationSettings = () => {
    const state = useStore(notifyState);
    const push = useStore(pushState);
    const hiding = useStore(hider).enabled;
    const inRoom = !!useStore(room);
    const sound = useStore(alertSound);
    const vibrate = useStore(alertVibrate);
    // iPhones have none for web pages
    const buzzes = typeof navigator !== "undefined" && "vibrate" in navigator;

    useEffect(() => {
        refreshNotifyState();
        void findPush();
        // The permission may be changed in the phone's settings
        window.addEventListener("focus", refreshNotifyState);
        return () => window.removeEventListener("focus", refreshNotifyState);
    }, []);

    const on = state === "on";

    const tester = (
        <button
            type="button"
            className={`${actionClass} self-start`}
            onClick={() => void test()}
        >
            Send a test
        </button>
    );

    return (
        <div className="flex flex-col gap-2">
            <Switch
                label="Notify me"
                hint={
                    hiding
                        ? "New questions, and when 1 minute is left."
                        : "Answers, and when your waiting question is sent."
                }
                checked={on}
                onChange={(next) =>
                    next ? void turnOnNotifications() : turnOffNotifications()
                }
            />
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
            <div className="grid grid-cols-2 gap-2">
                <Switch
                    label="Sound in the app"
                    checked={sound}
                    onChange={(next) => alertSound.set(next)}
                />
                {buzzes && (
                    <Switch
                        label="Vibration"
                        checked={vibrate}
                        onChange={(next) => alertVibrate.set(next)}
                    />
                )}
            </div>
            {tester}
            <details className="text-[13px]">
                <summary className="flex min-h-11 items-center">
                    Nothing arrives?
                </summary>
                <ul className="list-disc pl-5">
                    <li>
                        Android: in the app info, check that notifications are
                        not set to silent.
                    </li>
                    <li>Android: turn off battery saving for Chrome.</li>
                    <li>iPhone: open the app from the home screen icon.</li>
                    <li>Turn off Do Not Disturb.</li>
                </ul>
                {!(typeof navigator !== "undefined" && isIos()) && (
                    <>
                        <p>
                            Android: choose it as the notification sound of this
                            app.
                        </p>
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => void saveSound()}
                        >
                            Save the sound
                        </button>
                    </>
                )}
            </details>
        </div>
    );
};
