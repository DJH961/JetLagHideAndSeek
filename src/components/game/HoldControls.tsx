import { useStore } from "@nanostores/react";
import { Ban } from "lucide-react";
import { useState } from "react";

import { actionClass, inputClass, primaryClass } from "@/components/hider/styles";
import {
    gameClock,
    gameNow,
    hold,
    second,
    writeRecords,
} from "@/lib/game/ledger";
import { formatClock, type Hold, isHeld } from "@/lib/game/model";
import { MINUTE } from "@/lib/game/rules";
import { room } from "@/lib/share/roomSession";

const LENGTHS = [5, 10, 15, 30, 60];

/** Blocks questions for so many minutes, or until lifted when null. */
const block = (label: string, minutes: number | null) => {
    const from = Math.round(gameNow());
    writeRecords(
        {
            "q:hold": {
                from,
                until: minutes === null ? null : from + minutes * MINUTE,
                label: label.trim() || "Curse",
            } satisfies Hold,
        },
        { soon: true },
    );
};

function BlockForm({ onDone }: { onDone: () => void }) {
    const [label, setLabel] = useState("");
    const [own, setOwn] = useState("");
    const start = (minutes: number | null) => {
        block(label, minutes);
        onDone();
    };
    const ownMinutes = Number(own);

    return (
        <div className="flex flex-col gap-2">
            <input
                className={inputClass}
                placeholder="Name of the curse (optional)"
                aria-label="Name of the curse"
                maxLength={60}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
            />
            <p className="text-[15px]">Block questions for how long?</p>
            <div className="grid grid-cols-5 gap-1 [&>button]:px-1 [&>button]:text-[13px]">
                {LENGTHS.map((minutes) => (
                    <button
                        key={minutes}
                        type="button"
                        className={actionClass}
                        onClick={() => start(minutes)}
                    >
                        {minutes} min
                    </button>
                ))}
            </div>
            <form
                className="flex gap-2"
                onSubmit={(e) => {
                    e.preventDefault();
                    if (ownMinutes > 0) start(ownMinutes);
                }}
            >
                <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    className={inputClass}
                    placeholder="Own number of minutes"
                    aria-label="Own number of minutes"
                    value={own}
                    onChange={(e) => setOwn(e.target.value)}
                />
                <button
                    type="submit"
                    className={actionClass}
                    disabled={!(ownMinutes > 0)}
                >
                    Block
                </button>
            </form>
            <div className="flex gap-2 [&>button]:flex-1">
                <button
                    type="button"
                    className={primaryClass}
                    onClick={() => start(null)}
                >
                    Until I lift it
                </button>
                <button type="button" className={actionClass} onClick={onDone}>
                    Cancel
                </button>
            </div>
        </div>
    );
}

/** For hiders: a curse that blocks questions. */
export const HoldControls = () => {
    const inRoom = !!useStore(room);
    const clock = useStore(gameClock);
    const current = useStore(hold);
    const now = useStore(second) || gameNow();
    const [open, setOpen] = useState(false);
    if (!inRoom && !clock) return null;

    if (current && isHeld(current, now)) {
        return (
            <div className="flex items-center justify-between gap-2 rounded-md border-2 border-primary p-2">
                <p className="min-w-0 break-words text-[15px]" role="status">
                    <b className="block">Questions blocked: {current.label}</b>
                    <span className="tabular-nums">
                        {current.until === null
                            ? "Until you lift it"
                            : `${formatClock(current.until - now)} left`}
                    </span>
                </p>
                <button
                    type="button"
                    className={actionClass}
                    onClick={() =>
                        writeRecords({ "q:hold": null }, { soon: true })
                    }
                >
                    Lift
                </button>
            </div>
        );
    }

    if (open) return <BlockForm onDone={() => setOpen(false)} />;

    return (
        <button
            type="button"
            className={actionClass}
            onClick={() => setOpen(true)}
        >
            <Ban className="size-4 shrink-0" aria-hidden />
            Block questions (curse)
        </button>
    );
};
