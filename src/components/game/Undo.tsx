/** "Undo, 24 s": takes a misclick back while there is still time. */
import { useStore } from "@nanostores/react";
import { Undo2 } from "lucide-react";

import { asks, gameNow, records, replies, second } from "@/lib/game/ledger";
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
    className,
    onClick,
}: {
    seconds: number;
    className: string;
    onClick: () => void;
}) => (
    <button type="button" className={className} onClick={onClick}>
        <Undo2 aria-hidden className="size-4 shrink-0" />
        <span className="tabular-nums">Undo, {seconds} s</span>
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
        onClick={() => undoAsk(askKey)}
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
}) => (
    <Button
        seconds={seconds}
        className={className}
        onClick={() => takeBackReply(askKey)}
    />
);
