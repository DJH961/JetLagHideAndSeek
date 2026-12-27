/** The photo questions of the rulebook, to ask for one. */
import { useStore } from "@nanostores/react";
import { Camera, ChevronDown, ChevronUp, Copy } from "lucide-react";
import { useState } from "react";
import { toast } from "react-toastify";

import { primaryClass } from "@/components/hider/styles";
import {
    askPhoto,
    asks,
    blockedNow,
    houseRules,
    queue,
    replies,
    second,
    sizeNow,
} from "@/lib/game/ledger";
import { isVetoed, timesAsked } from "@/lib/game/model";
import {
    photoLabel,
    type PhotoRule,
    photoRulesFor,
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
        toast.success("Copied. Send it to the hiders.", {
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
    const times = timesAsked(subject, $asks, $replies);
    const vetoed = isVetoed(subject, $asks, $replies, useStore(houseRules));
    const waiting = $queue?.photo?.subject === subject;
    const state = vetoed
        ? "Vetoed, not again this round"
        : waiting
          ? "Waiting to be asked"
          : times > 0
            ? `Asked, again costs ${times + 1}x`
            : null;
    const request = requestText(rule, answerMinutes("photo", size));

    const ask = () => {
        if (askPhoto(subject, photoLabel(rule)) === "queued") {
            toast.info(
                `${rule.name}: cannot be asked yet. It is sent as soon as allowed.`,
            );
        }
        onClose();
    };

    return (
        <li className="py-1">
            <button
                type="button"
                aria-expanded={open}
                onClick={onToggle}
                className="flex min-h-11 w-full items-center gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
                <span
                    className={cn(
                        "min-w-0 flex-1 break-words",
                        state && "text-muted-foreground",
                    )}
                >
                    <span className="block text-[15px] font-semibold">
                        {rule.name}
                    </span>
                    {state && (
                        <span className="block text-[13px]">{state}</span>
                    )}
                </span>
                {open ? (
                    <ChevronUp aria-hidden className="size-5 shrink-0" />
                ) : (
                    <ChevronDown aria-hidden className="size-5 shrink-0" />
                )}
            </button>
            {open && (
                <div className="flex flex-col gap-2 pb-2">
                    <Conditions rule={rule} />
                    {!inRoom ? (
                        <>
                            <p className="whitespace-pre-line rounded-md bg-muted p-2 text-[13px]">
                                {request}
                            </p>
                            <button
                                type="button"
                                className={primaryClass}
                                onClick={() => void copy(request)}
                            >
                                <Copy aria-hidden className="size-4" />
                                Copy request
                            </button>
                        </>
                    ) : hiding ? (
                        <p className="text-[13px]">Only the seekers ask.</p>
                    ) : (
                        <button
                            type="button"
                            className={primaryClass}
                            disabled={vetoed || waiting}
                            onClick={ask}
                        >
                            <Camera aria-hidden className="size-4" />
                            Ask for this photo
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
    const [open, setOpen] = useState<string | null>(null);
    // What keeps them from asking changes with time
    useStore(second);
    const blocked = inRoom && !hiding && !!blockedNow();

    return (
        <div className="flex flex-col gap-2 text-foreground">
            <p className="text-[13px] text-muted-foreground">
                Hiders have {answerMinutes("photo", size)} minutes. Tap one for
                what it must show.
            </p>
            {blocked && (
                <p className="text-[13px]">
                    You cannot ask right now. What you pick is sent as soon as
                    allowed, and takes the place of anything already waiting.
                </p>
            )}
            <ul className="flex flex-col divide-y divide-border">
                {photoRulesFor(size).map((rule) => (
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
