/** The photo questions of the rulebook, to make one a draft. */
import { useStore } from "@nanostores/react";
import { useState } from "react";
import { toast } from "react-toastify";

import { WhenAsking } from "@/components/cards/base";
import { openCard } from "@/components/cards/holding";
import { choosePhotos } from "@/components/game/HouseRules";
import { noticeToast } from "@/components/game/NoticeToast";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { Camera, ClipboardCheck, Info, ListPlus } from "@/components/icons";
import { entryIcon, SubjectTile } from "@/components/SubjectTile";
import { showQuestion } from "@/lib/appearance";
import { isOut } from "@/lib/game/catalog";
import { bannedBy } from "@/lib/game/curseEffects";
import {
    asks,
    blockedNow,
    curses,
    draftPhoto,
    gameClock,
    hidesAlone,
    houseRules,
    isAskedAlone,
    photoDrafts,
    replies,
    second,
    sendPhotoAsk,
    sizeNow,
    waiting,
} from "@/lib/game/ledger";
import { timesAsked } from "@/lib/game/model";
import {
    photoLabel,
    type PhotoRule,
    photosInPlay,
    photoSubject,
    requestText,
} from "@/lib/game/photoRules";
import { stopForRest } from "@/lib/game/resting";
import { answerMinutes } from "@/lib/game/rules";
import { hider } from "@/lib/hider";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

import { Conditions } from "./Conditions";

const copy = async (text: string) => {
    try {
        await navigator.clipboard.writeText(text);
        noticeToast(ClipboardCheck, "Copied", {
            detail: "Send it to the hiders",
            toastId: "photo-copy",
        });
    } catch {
        toast.error("Could not copy. Type it yourself.", {
            toastId: "photo-copy",
        });
    }
};

/**
 * For a hider without a room, who adds what the seekers ask: whether they can
 * ask now. Null for everybody else.
 */
const useEnters = () => {
    useStore(second);
    const alone = useStore(hidesAlone);
    const clock = useStore(gameClock);
    return alone ? !clock || isAskedAlone() : null;
};

const Row = ({
    rule,
    open,
    onToggle,
    onClose,
}: {
    rule: PhotoRule;
    open: boolean;
    onToggle: () => void;
    onClose: () => void;
}) => {
    const subject = photoSubject(rule.id);
    const $asks = useStore(asks);
    const $replies = useStore(replies);
    const $drafts = useStore(photoDrafts);
    const $waiting = useStore(waiting);
    const size = useStore(sizeNow);
    const inRoom = !!useStore(room);
    const hiding = useStore(hider).enabled;
    const enters = useEnters();
    const rules = useStore(houseRules);
    const times = rules.xOnce ? 0 : timesAsked(subject, $asks, $replies);
    useStore(curses);
    const cursed = bannedBy(subject);
    const vetoed = !!cursed || isOut(subject);
    /** As on the map, a draft stays one while it waits in line. */
    const isDraft = $drafts.some((d) => d.photo.subject === subject);
    const inLine = $waiting.some((w) => w.photo?.subject === subject);
    const used = cursed
        ? `Cursed off: ${cursed}`
        : vetoed
          ? rules.xOnce
              ? "Asked already, the others come first"
              : "Vetoed, not again this round"
          : inLine
            ? "Waiting to be asked"
            : times > 0
              ? `Asked, again costs ${times + 1}x`
              : null;
    const state =
        [isDraft && !inLine && "Draft", used].filter(Boolean).join(" · ") ||
        null;
    const request = requestText(rule, answerMinutes("photo", size, rules));

    const ask = () => {
        const key = Math.random();
        sendPhotoAsk(key, { subject, label: photoLabel(rule) });
        showQuestion(key, "questions");
        onClose();
    };

    /** Nothing is asked yet: its card, new or there already, sends it. */
    const draft = () => {
        if (stopForRest()) return;
        const key = draftPhoto({ subject, label: photoLabel(rule) });
        openCard.set(key);
        showQuestion(key, "questions");
        onClose();
    };

    /** Entering a repeat, which costs more, asks to be sure. */
    const pick = () => {
        if (enters === false || (enters && (vetoed || times > 0))) {
            onToggle();
        } else if (enters) ask();
        else if (!inRoom) {
            // Sent by hand, but it stands in the list like any other
            void copy(request);
            draft();
        } else if (hiding) onToggle();
        else draft();
    };

    return (
        <li>
            <div className="flex items-center">
                <button
                    type="button"
                    onClick={pick}
                    className="flex min-h-[52px] min-w-0 flex-1 items-center gap-2.5 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                    <SubjectTile
                        kind="photo"
                        icon={entryIcon({ type: "photo", subject })}
                        asked={!!state}
                        className="size-10"
                    />
                    <span className="min-w-0 flex-1">
                        <span
                            className={cn(
                                "block break-words text-[15px] font-semibold leading-tight",
                                state && "text-muted-foreground",
                            )}
                        >
                            {rule.name}
                        </span>
                        {state && (
                            <span className="block text-[13px] text-muted-foreground">
                                {state}
                            </span>
                        )}
                    </span>
                </button>
                <button
                    type="button"
                    aria-expanded={open}
                    aria-label={`Rules for ${rule.name}`}
                    onClick={onToggle}
                    className="flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                    <Info aria-hidden className="size-5" />
                </button>
            </div>
            {open && (
                <div className="flex flex-col gap-2 pb-2">
                    <Conditions rule={rule} />
                    {enters && times > 0 && !vetoed && (
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={ask}
                        >
                            <Camera aria-hidden className="size-4" />
                            Asked again, draw {times + 1}x
                        </button>
                    )}
                </div>
            )}
        </li>
    );
};

export const PhotoPicker = ({ onClose }: { onClose: () => void }) => {
    const size = useStore(sizeNow);
    const inRoom = !!useStore(room);
    const hiding = useStore(hider).enabled;
    const enters = useEnters();
    const rules = useStore(houseRules);
    const [open, setOpen] = useState<string | null>(null);
    // What keeps them from asking changes with time
    useStore(second);
    const blocked = inRoom && !hiding && !!blockedNow();

    return (
        <div className="flex flex-col gap-2 text-foreground">
            <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 text-[13px] text-muted-foreground">
                    {enters !== null
                        ? enters
                            ? "Tap the one the seekers asked for."
                            : "The seekers cannot ask right now."
                        : !inRoom
                          ? "Tap one to add it and copy the request for the hiders."
                          : hiding
                            ? "Only the seekers ask."
                            : `Tap one to make it a draft, and send it when you like. Hiders then have ${answerMinutes("photo", size, rules)} minutes.`}
                </p>
                <button
                    type="button"
                    className={cn(actionClass, "shrink-0 text-[13px]")}
                    onClick={() => {
                        onClose();
                        choosePhotos();
                    }}
                >
                    <ListPlus aria-hidden className="size-4" />
                    Edit list
                </button>
            </div>
            {blocked && (
                <p className="text-[13px]">
                    You cannot ask right now, but a draft is ready for later.
                </p>
            )}
            <WhenAsking />
            <ul className="flex flex-col divide-y divide-border">
                {photosInPlay(size, rules.photos, rules.xPhotos).map((rule) => (
                    <Row
                        key={rule.id}
                        rule={rule}
                        open={open === rule.id}
                        onToggle={() =>
                            setOpen(open === rule.id ? null : rule.id)
                        }
                        onClose={onClose}
                    />
                ))}
            </ul>
        </div>
    );
};
