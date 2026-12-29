/** The photo questions of the rulebook, to ask for one. */
import { useStore } from "@nanostores/react";
import { Camera, ClipboardCheck, Info, ListPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "react-toastify";

import { WhenAsking } from "@/components/cards/base";
import { askOrExplain } from "@/components/game/AskSheet";
import { choosePhotos } from "@/components/game/HouseRules";
import { noticeToast } from "@/components/game/NoticeToast";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { isOut } from "@/lib/game/catalog";
import { bannedBy } from "@/lib/game/curseEffects";
import {
    asks,
    blockedNow,
    curses,
    houseRules,
    queue,
    replies,
    second,
    sizeNow,
} from "@/lib/game/ledger";
import { timesAsked } from "@/lib/game/model";
import {
    photoLabel,
    type PhotoRule,
    photosInPlay,
    photoSubject,
    requestText,
} from "@/lib/game/photoRules";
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
    const $queue = useStore(queue);
    const size = useStore(sizeNow);
    const inRoom = !!useStore(room);
    const hiding = useStore(hider).enabled;
    const rules = useStore(houseRules);
    const times = rules.xOnce ? 0 : timesAsked(subject, $asks, $replies);
    useStore(curses);
    const cursed = bannedBy(subject);
    const vetoed = !!cursed || isOut(subject);
    const waiting = $queue?.photo?.subject === subject;
    const state = cursed
        ? `Cursed off: ${cursed}`
        : vetoed
          ? rules.xOnce
              ? "Asked already, the others come first"
              : "Vetoed, not again this round"
          : waiting
            ? "Waiting to be asked"
            : times > 0
              ? `Asked, again costs ${times + 1}x`
              : null;
    const request = requestText(rule, answerMinutes("photo", size, rules));

    const ask = () => {
        askOrExplain({
            key: Math.random(),
            photo: { subject, label: photoLabel(rule) },
        });
        onClose();
    };

    /** One tap asks; only a repeat, which costs more, asks to be sure. */
    const pick = () => {
        if (!inRoom) {
            void copy(request);
            onClose();
        } else if (hiding || vetoed || waiting || times > 0) onToggle();
        else ask();
    };

    return (
        <li>
            <div className="flex items-center">
                <button
                    type="button"
                    onClick={pick}
                    className="flex min-h-11 min-w-0 flex-1 flex-col justify-center rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                    <span
                        className={cn(
                            "break-words text-[15px] font-semibold",
                            state && "text-muted-foreground",
                        )}
                    >
                        {rule.name}
                    </span>
                    {state && (
                        <span className="text-[13px] text-muted-foreground">
                            {state}
                        </span>
                    )}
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
                    {inRoom && !hiding && times > 0 && !vetoed && !waiting && (
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={ask}
                        >
                            <Camera aria-hidden className="size-4" />
                            Ask again, hiders draw {times + 1}x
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
    const rules = useStore(houseRules);
    const [open, setOpen] = useState<string | null>(null);
    // What keeps them from asking changes with time
    useStore(second);
    const blocked = inRoom && !hiding && !!blockedNow();

    return (
        <div className="flex flex-col gap-2 text-foreground">
            <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 text-[13px] text-muted-foreground">
                    {!inRoom
                        ? "Tap one to copy the request for the hiders."
                        : hiding
                          ? "Only the seekers ask."
                          : `Tap one to ask for it. Hiders have ${answerMinutes("photo", size, rules)} minutes.`}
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
                    You cannot ask right now, but what you pick can wait in
                    line.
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
