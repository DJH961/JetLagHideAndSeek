import { useStore } from "@nanostores/react";
import { useEffect } from "react";
import { toast } from "react-toastify";

import { actionClass } from "@/components/hider/styles";
import { BellRing, Download, Vibrate, Volume2 } from "@/components/icons";
import { Heading, Row, Rows, SwitchRow } from "@/components/tabs/parts";
import { hider } from "@/lib/hider";
import { openPage } from "@/lib/panelPages";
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

/** iPhones have none for web pages. */
const buzzes = () => typeof navigator !== "undefined" && "vibrate" in navigator;

/** Why nothing would arrive, or what to know about it. */
const useNotifyNote = () => {
    const state = useStore(notifyState);
    const push = useStore(pushState);
    const inRoom = !!useStore(room);
    if (state === "unsupported")
        return "This browser cannot show notifications.";
    if (state === "install")
        return 'On iPhone, first use Share, then "Add to Home Screen", and open the app from there.';
    if (state === "blocked")
        return "Blocked. Allow notifications for this site in the browser or phone settings.";
    if (state !== "on") return null;
    if (!inRoom) return "They start once you are in a room.";
    return push === "none"
        ? "Works while the app is open in the background."
        : null;
};

/** Turns phone notifications on, and leads to the sounds; within `Rows`. */
export const NotificationRows = () => {
    const on = useStore(notifyState) === "on";
    const note = useNotifyNote();
    const hiding = useStore(hider).enabled;
    const sound = useStore(alertSound);
    const vibrate = useStore(alertVibrate) && buzzes();

    useEffect(() => {
        refreshNotifyState();
        void findPush();
        // The permission may be changed in the phone's settings
        window.addEventListener("focus", refreshNotifyState);
        return () => window.removeEventListener("focus", refreshNotifyState);
    }, []);

    return (
        <>
            <SwitchRow
                icon={BellRing}
                title="Notify me"
                hint={
                    <>
                        {hiding
                            ? "New questions, and when 1 minute is left"
                            : "Answers, and when a question is sent"}
                        {note && (
                            <span className="mt-0.5 block text-foreground">
                                {note}
                            </span>
                        )}
                    </>
                }
                checked={on}
                onChange={(next) =>
                    next ? void turnOnNotifications() : turnOffNotifications()
                }
            />
            <Row
                icon={Volume2}
                title="Sound and vibration"
                value={
                    sound && (vibrate || !buzzes())
                        ? "On"
                        : sound
                          ? "Sound only"
                          : vibrate
                            ? "Vibration only"
                            : "Off"
                }
                onClick={() => openPage("settings", "sound")}
            />
        </>
    );
};

/** The page "Sound and vibration". */
export const SoundPage = () => {
    const sound = useStore(alertSound);
    const vibrate = useStore(alertVibrate);
    return (
        <>
            <Rows>
                <SwitchRow
                    icon={Volume2}
                    title="Sound in the app"
                    checked={sound}
                    onChange={(next) => alertSound.set(next)}
                />
                {buzzes() && (
                    <SwitchRow
                        icon={Vibrate}
                        title="Vibration"
                        checked={vibrate}
                        onChange={(next) => alertVibrate.set(next)}
                    />
                )}
            </Rows>
            <button
                type="button"
                className={`${actionClass} mx-2`}
                onClick={() => void test()}
            >
                <BellRing className="size-4" aria-hidden />
                Send a test
            </button>
            <Heading big plain>
                Nothing arrives?
            </Heading>
            <ul className="list-disc pl-9 pr-4 text-[13px]">
                <li>
                    Android: in the app info, check that notifications are not
                    set to silent.
                </li>
                <li>Android: turn off battery saving for Chrome.</li>
                <li>iPhone: open the app from the home screen icon.</li>
                <li>Turn off Do Not Disturb.</li>
            </ul>
            {!(typeof navigator !== "undefined" && isIos()) && (
                <>
                    <p className="px-4 text-[13px]">
                        Android can use the app&apos;s sound for its
                        notifications: save it here, then choose it in the
                        phone&apos;s settings.
                    </p>
                    <button
                        type="button"
                        className={`${actionClass} mx-2`}
                        onClick={() => void saveSound()}
                    >
                        <Download className="size-4" aria-hidden />
                        Save the sound
                    </button>
                </>
            )}
        </>
    );
};
