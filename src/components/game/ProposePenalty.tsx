import { useStore } from "@nanostores/react";
import { useEffect, useRef, useState } from "react";

import { noticeToast } from "@/components/game/NoticeToast";
import {
    actionClass,
    boxClass,
    checkClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { Ban, Check, Flag, Scale, Send, Timer } from "@/components/icons";
import { Note, Sheet } from "@/components/share/parts";
import {
    agreedBy,
    agreePenalty,
    mySide,
    proposePenalty,
    removePenalty,
    savedResult,
} from "@/lib/game/clock";
import { askOf, asks, gameClock, penalties, results } from "@/lib/game/ledger";
import type { Penalty } from "@/lib/game/model";
import { hider } from "@/lib/hider";
import { room } from "@/lib/share/roomSession";
import { RANK } from "@/lib/topItems";
import { cn } from "@/lib/utils";

import { Line } from "./Line";
import { Top } from "./Top";

const step = cn(actionClass, "shrink-0 px-0 min-w-11 tabular-nums");

/** A number of minutes: type it, or add to it with a tap. */
export const Minutes = ({
    label,
    value,
    onChange,
}: {
    label: string;
    value: number;
    onChange: (minutes: number) => void;
}) => {
    const set = (minutes: number) =>
        onChange(Math.min(999, Math.max(0, Math.round(minutes) || 0)));
    return (
        <div className="flex flex-col gap-1">
            <span className="text-[13px]">{label}</span>
            <div className="flex gap-1">
                <button
                    type="button"
                    className={step}
                    aria-label="1 minute less"
                    onClick={() => set(value - 1)}
                >
                    -1
                </button>
                <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    aria-label={label}
                    className={cn(
                        inputClass,
                        "px-1 text-center tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none",
                    )}
                    value={value === 0 ? "" : value}
                    placeholder="0"
                    onChange={(e) => set(Number(e.target.value))}
                />
                {[1, 5, 10].map((more) => (
                    <button
                        key={more}
                        type="button"
                        className={step}
                        aria-label={`${more} ${more === 1 ? "minute" : "minutes"} more`}
                        onClick={() => set(value + more)}
                    >
                        +{more}
                    </button>
                ))}
            </div>
        </div>
    );
};

const PHOTO = "Photo does not follow the rules";
const REASONS = [PHOTO, "Wrong answer", "Other"];

const firstReason = (askKey: number, reason?: string) => {
    if (reason && REASONS.includes(reason)) return reason;
    if (reason) return /photo/i.test(reason) ? PHOTO : "Other";
    return askOf(askKey)?.type === "photo" ? PHOTO : "Wrong answer";
};

const ReportSheet = ({
    askKey,
    reason,
    onClose,
}: {
    askKey: number;
    reason?: string;
    onClose: () => void;
}) => {
    const inRoom = !!useStore(room);
    const [chosen, setChosen] = useState(() => firstReason(askKey, reason));
    const [minutes, setMinutes] = useState(10);
    const label = useStore(asks).find((a) => a.key === askKey)?.label;
    return (
        <Sheet label="Report a problem" onDismiss={onClose}>
            <h2 className="font-show text-[15px]">Report a problem</h2>
            {label && <p className="text-[15px]">{label}</p>}
            <fieldset>
                <legend className="sr-only">What is wrong</legend>
                {REASONS.map((r) => (
                    <label key={r} className={checkClass}>
                        <input
                            type="radio"
                            name="penalty-reason"
                            className={boxClass}
                            checked={chosen === r}
                            onChange={() => setChosen(r)}
                        />
                        {r}
                    </label>
                ))}
            </fieldset>
            <Minutes
                label="Minutes off the hiding time"
                value={minutes}
                onChange={setMinutes}
            />
            <Note>
                The rulebook names no number, so pick one that feels fair.
                {inRoom && " It counts once the other side agrees."}
            </Note>
            <button type="button" className={actionClass} onClick={onClose}>
                Cancel
            </button>
            <button
                type="button"
                className={primaryClass}
                disabled={minutes === 0}
                onClick={() => {
                    proposePenalty({ askKey, reason: chosen, minutes });
                    if (inRoom) noticeToast(Send, "Sent");
                    else noticeToast(Timer, `${minutes} min off`);
                    onClose();
                }}
            >
                {inRoom ? `Ask for ${minutes} min` : `Deduct ${minutes} min`}
            </button>
        </Sheet>
    );
};

/** Lets either side ask for a time deduction for a question. */
export const ProposePenalty = ({
    askKey,
    reason,
    className,
}: {
    askKey: number;
    reason?: string;
    /** Among the small actions of a card. */
    className?: string;
}) => {
    const clock = useStore(gameClock);
    const saved = savedResult(clock, useStore(results));
    const [open, setOpen] = useState(false);
    // Without a clock there is no time to take off
    if (!clock || saved) return null;
    return (
        <>
            <button
                type="button"
                aria-label="Report a problem"
                className={
                    className ?? cn(actionClass, "self-start text-[13px]")
                }
                onClick={() => setOpen(true)}
            >
                {className && <Flag aria-hidden />}
                {className ? "Problem" : "Report a problem"}
            </button>
            {open && (
                <ReportSheet
                    askKey={askKey}
                    reason={reason}
                    onClose={() => setOpen(false)}
                />
            )}
        </>
    );
};

const decline = (penalty: Penalty) => {
    removePenalty(penalty.id);
    noticeToast(Ban, "Declined", {
        detail: penalty.minutes < 0 ? "No time added" : "No time off",
    });
};

/** Decline and Agree, for a row of two. */
export const AnswerButtons = ({ penalty }: { penalty: Penalty }) => (
    <>
        <button
            type="button"
            className={actionClass}
            onClick={() => decline(penalty)}
        >
            Decline
        </button>
        <button
            type="button"
            className={primaryClass}
            onClick={() => agreePenalty(penalty.id)}
        >
            <Check aria-hidden className="size-4 shrink-0" />
            Agree
        </button>
    </>
);

/** Agree and Decline for a deduction the other side asked for. */
export const PenaltyAnswer = ({ penalty }: { penalty: Penalty }) => (
    <div className="grid grid-cols-2 gap-2">
        <AnswerButtons penalty={penalty} />
    </div>
);

/** A line under the clock while a deduction waits for this side. */
export const PenaltyPrompt = () => {
    const all = useStore(penalties);
    const side = mySide(useStore(hider).enabled);
    const labels = useStore(asks);
    const waiting = all.filter((p) => !agreedBy(p, side));

    // Tells the side which asked when its request is gone
    const asked = useRef(new Map<string, string>());
    useEffect(() => {
        const ids = new Set(all.map((p) => p.id));
        for (const [id, reason] of asked.current) {
            if (!ids.has(id)) {
                noticeToast(Ban, "Dropped", { detail: reason });
            }
        }
        asked.current = new Map(
            all
                .filter((p) => !(p.seekersAgree && p.hidersAgree))
                .filter((p) => agreedBy(p, side))
                .map((p) => [p.id, p.reason]),
        );
    }, [all, side]);

    const next = waiting[0];
    if (!next) return null;
    const label = labels.find((a) => a.key === next.askKey)?.label;
    // Below zero is a gain of the hiders
    const title =
        next.minutes < 0
            ? `Give the hiders ${-next.minutes} min?`
            : `Take ${next.minutes} min off?`;
    return (
        <>
            <Top
                id="penalty"
                rank={RANK.penalty}
                Icon={Scale}
                text={next.minutes < 0 ? `Give ${-next.minutes} min?` : title}
                tone="ask"
                about={waiting.map((p) => p.id)}
            />
            <Line
                id="penalty"
                Icon={Scale}
                tone="ask"
                title={title}
                detail={
                    <>
                        {next.reason}
                        {label && `, ${label}`}
                        {waiting.length > 1 && ` (${waiting.length - 1} more)`}
                    </>
                }
            >
                <AnswerButtons penalty={next} />
            </Line>
        </>
    );
};
