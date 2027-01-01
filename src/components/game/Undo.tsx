/** "Undo, 24 s": takes a misclick back while there is still time. */
import { useStore } from "@nanostores/react";

import { openCard } from "@/components/cards/holding";
import { Undo2 } from "@/components/icons";
import {
    asks,
    gameNow,
    isPhotoKey,
    nextPhotoKey,
    records,
    replies,
    replyOf,
    second,
} from "@/lib/game/ledger";
import { askUndoLeft, replyUndoLeft, undoAsk } from "@/lib/game/undo";
import { takeBackReply } from "@/lib/hiderController";

/** Seconds left to take back; 0 once it is too late. */
const useLeft = (
    left: (key: number, now: number) => number,
    askKey: number,
) => {
    // Also the house rules, which say how long there is
    useStore(records);
    useStore(asks);
    useStore(replies);
    const now = useStore(second) || gameNow();
    return Math.ceil(left(askKey, now) / 1000);
};

export const useAskUndo = (askKey: number) => useLeft(askUndoLeft, askKey);
export const useReplyUndo = (askKey: number) => useLeft(replyUndoLeft, askKey);

const Button = ({
    seconds,
    until,
    className,
    onClick,
}: {
    /** For a held back answer: the deadline, said instead of the seconds. */
    until?: number;
    seconds: number;
    className: string;
    onClick: () => void;
}) => (
    <button type="button" className={className} onClick={onClick}>
        <Undo2 aria-hidden className="size-4 shrink-0" />
        <span className="tabular-nums">
            {until === undefined
                ? `Undo, ${seconds} s`
                : `Undo until ${new Date(until).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                  })}`}
        </span>
    </button>
);

export const UndoAsk = ({
    askKey,
    seconds,
    className,
}: {
    askKey: number;
    seconds: number;
    className: string;
}) => (
    <Button
        seconds={seconds}
        className={className}
        onClick={() => {
            const photo = isPhotoKey(askKey);
            if (undoAsk(askKey) && photo) openCard.set(nextPhotoKey(askKey));
        }}
    />
);

export const UndoReply = ({
    askKey,
    seconds,
    className,
}: {
    askKey: number;
    seconds: number;
    className: string;
}) => {
    const told = replyOf(askKey);
    const held = !!told && told.revealAt > gameNow();
    return (
        <Button
            seconds={seconds}
            until={held ? told.revealAt : undefined}
            className={className}
            onClick={() => takeBackReply(askKey)}
        />
    );
};
