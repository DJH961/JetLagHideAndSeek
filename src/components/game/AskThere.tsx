/** "Ask when I get there": a question goes out once a seeker is at its pin. */
import { useStore } from "@nanostores/react";
import { atom } from "nanostores";
import { useEffect } from "react";

import { startsTravel } from "@/components/cards/travel";
import { distanceText } from "@/components/EndgameBanner";
import { actionClass } from "@/components/hider/styles";
import { MapPin, Send } from "@/components/icons";
import { questions } from "@/lib/context";
import { closedAsk, inClosedCircle } from "@/lib/game/cursePlace";
import { askOf } from "@/lib/game/ledger";
import {
    asksThere,
    isThere,
    metres,
    noteFix,
    notThere,
    otherSeekers,
    pinOf,
} from "@/lib/game/pinCheck";
import { gps } from "@/lib/gps";
import { hider } from "@/lib/hider";
import { alertVibrate, signal } from "@/lib/share/alerts";
import { players, stageOf } from "@/lib/share/gameRoom";
import { makeNotice, showSystemNotice } from "@/lib/share/notify";
import { room } from "@/lib/share/roomSession";
import { questionTitle } from "@/lib/share/send";

import { put } from "./AskSheet";
import { noticeToast } from "./NoticeToast";

type Place = ReturnType<typeof noteFix>;
/** Where this phone is, while a question waits for that. */
const place = atom<Place | null>(null);

const pinFor = (key: number) => {
    const question = questions.get().find((q) => q.key === key);
    return question && stageOf(question) === "draft"
        ? pinOf(question, startsTravel(key))
        : null;
};

const arrive = (key: number) => {
    notThere(key);
    // The seekers have to say whether they are really out of it
    if (inClosedCircle({ key })) return closedAsk.set({ key });
    const question = questions.get().find((q) => q.key === key);
    const label = question ? questionTitle(question) : "Your question";
    const start = startsTravel(key);
    const outcome = put({ key });
    const sent = !!askOf(key) || (start && outcome === true);
    const title = sent
        ? start
            ? "At the pin: start sent"
            : "At the pin: question sent"
        : outcome === "queued"
          ? "At the pin: question waits"
          : "At the pin, but not sent";
    const detail = sent
        ? label
        : outcome === "queued"
          ? `${label}. It goes out as soon as you may ask.`
          : `${label}. Send it by hand.`;
    const notice = makeNotice(
        title,
        detail,
        `there-${key}`,
        sent ? "info" : "warning",
    );
    signal(notice.kind, notice.tag);
    // The app is open for this to work, but the phone may be in a hand or bag
    void showSystemNotice(notice, key, {
        force: true,
        vibrate: alertVibrate.get(),
    });
    noticeToast(sent ? Send : MapPin, title, { detail, autoClose: 8000 });
};

/** Whoever of the seekers gets there first counts. */
const seekersNow = (own: Place | null) => [
    ...(own ? [own] : []),
    ...otherSeekers(),
];

const look = () => {
    const now = place.get();
    for (const key of asksThere.get()) {
        const pin = pinFor(key);
        // Asked by another seeker, or deleted
        if (!pin) notThere(key);
        else if (seekersNow(now).some((x) => isThere(pin, x))) arrive(key);
    }
};

/** Watches the way, only while a question waits for it. */
export const AskThere = () => {
    const keys = useStore(asksThere);
    const inRoom = !!useStore(room);
    const hiding = useStore(hider).enabled;
    const all = useStore(questions);
    const team = useStore(players);
    const on = keys.length > 0 && inRoom && !hiding;
    useEffect(() => {
        if (!on) return;
        const from = gps();
        const id = from?.watchPosition(
            ({ coords }) => {
                place.set(noteFix(coords));
                look();
            },
            () => {},
            { enableHighAccuracy: true },
        );
        return () => {
            if (id !== undefined) from?.clearWatch(id);
            place.set(null);
        };
    }, [on]);
    // Another seeker may be there, its pin moved, or somebody else asked it
    useEffect(() => {
        if (on) look();
    }, [on, all, team]);
    return null;
};

/** On its card, in place of the button to send it. */
export const ThereActions = ({
    askKey,
    onAsk,
}: {
    askKey: number;
    onAsk: () => void;
}) => {
    useStore(questions);
    useStore(players);
    const now = useStore(place);
    const pin = pinFor(askKey);
    const left = pin && Math.min(...seekersNow(now).map((x) => metres(pin, x)));
    return (
        <>
            <p
                role="status"
                className="flex items-center gap-1.5 text-[15px] font-semibold tabular-nums"
            >
                <MapPin aria-hidden className="size-4 shrink-0" />
                <span className="min-w-0">
                    Goes out when a seeker is there
                    {left !== null &&
                        Number.isFinite(left) &&
                        `, ${distanceText(left)} to go`}
                </span>
            </p>
            <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => notThere(askKey)}
                >
                    Do not ask
                </button>
                <button type="button" className={actionClass} onClick={onAsk}>
                    Ask now
                </button>
            </div>
        </>
    );
};
