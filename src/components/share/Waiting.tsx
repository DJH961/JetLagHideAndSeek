/** What waits for this player, seen whichever part of the room is open. */
import { persistentAtom } from "@nanostores/persistent";
import { useStore } from "@nanostores/react";
import { useEffect } from "react";

import { actionClass } from "@/components/hider/styles";
import { questions } from "@/lib/context";
import {
    checkable,
    checkRequest,
    checkResult,
    isPending,
} from "@/lib/game/check";
import { agreedBy, mySide, savedResult } from "@/lib/game/clock";
import { gameClock, penalties, replies, results } from "@/lib/game/ledger";
import type { GameTab } from "@/lib/gameTab";
import { hider } from "@/lib/hider";
import { locationState, shareLocation } from "@/lib/share/gameRoom";
import { cn } from "@/lib/utils";

/** The check result which the seekers have already looked at. */
const seenCheck = persistentAtom<string>("roomSeenCheck", "");

const Notice = ({
    text,
    action,
    onClick,
}: {
    text: string;
    action: string;
    onClick: () => void;
}) => (
    <div className="flex items-center justify-between gap-2 rounded-md border-2 border-primary pl-3 pr-0.5">
        <p role="status" className="min-w-0 text-[15px] font-semibold">
            {text}
        </p>
        <button
            type="button"
            className={cn(actionClass, "shrink-0 text-[13px]")}
            onClick={onClick}
        >
            {action}
        </button>
    </div>
);

export const Waiting = ({
    tab,
    checking,
    onOpen,
}: {
    tab: GameTab;
    /** The answer check is on screen. */
    checking: boolean;
    onOpen: (to: GameTab | "check") => void;
}) => {
    const hiding = useStore(hider).enabled;
    const clock = useStore(gameClock);
    const saved = savedResult(clock, useStore(results));
    const $penalties = useStore(penalties);
    const request = useStore(checkRequest);
    const result = useStore(checkResult);
    const $questions = useStore(questions);
    const $replies = useStore(replies);
    const seen = useStore(seenCheck);
    const $share = useStore(shareLocation);
    const { state } = useStore(locationState);

    const side = mySide(hiding);
    const deductions =
        clock && !saved
            ? $penalties.filter((p) => !agreedBy(p, side)).length
            : 0;
    const toCheck =
        hiding &&
        isPending(request, result) &&
        checkable($questions, $replies).length > 0;
    const corrected = hiding
        ? 0
        : (result?.answers.filter((a) => a.status === "corrected").length ?? 0);
    const news = corrected > 0 && seen !== String(result?.at);
    const blocked = !hiding && $share && state === "blocked";

    useEffect(() => {
        if (checking && news) seenCheck.set(String(result?.at));
    }, [checking, news, result]);

    return (
        <>
            {deductions > 0 && tab !== "game" && (
                <Notice
                    text={
                        deductions === 1
                            ? "1 deduction to agree"
                            : `${deductions} deductions to agree`
                    }
                    action="Show"
                    onClick={() => onOpen("game")}
                />
            )}
            {toCheck && !checking && (
                <Notice
                    text="The seekers ask you to check all answers"
                    action="Check"
                    onClick={() => onOpen("check")}
                />
            )}
            {news && !checking && (
                <Notice
                    text={
                        corrected === 1
                            ? "The hiders corrected 1 answer"
                            : `The hiders corrected ${corrected} answers`
                    }
                    action="Show"
                    onClick={() => onOpen("check")}
                />
            )}
            {blocked && tab !== "players" && (
                <Notice
                    text="Your location is blocked"
                    action="How to fix"
                    onClick={() => onOpen("players")}
                />
            )}
        </>
    );
};
