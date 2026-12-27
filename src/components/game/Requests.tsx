/** What the other side asks for, and what became of my side's requests. */
import { useStore } from "@nanostores/react";
import { Ban, Check } from "lucide-react";
import { useEffect, useRef } from "react";

import { noticeToast } from "@/components/game/NoticeToast";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { mySide } from "@/lib/game/clock";
import { ruleChangeText } from "@/lib/game/flow";
import {
    gameNow,
    houseRules,
    requests,
    second,
    sizeNow,
} from "@/lib/game/ledger";
import type { Request } from "@/lib/game/model";
import { agreeRequest, declineRequest, makeGood } from "@/lib/game/requests";
import { MINUTE } from "@/lib/game/rules";
import { hider } from "@/lib/hider";

type BlockRequest = Extract<Request, { type: "block" }>;

const CLAIM: Record<BlockRequest["why"], string> = {
    hold: "the curse was lifted",
    hiding: "the hiding time was over",
    paused: "the game went on",
    waiting: "you gave the answer",
};

/** "9 min off the hiding time", "4 min less to answer the next question". */
const effectText = (request: BlockRequest, now: number) => {
    const { shorter, off } = makeGood(request, now);
    return (
        [
            shorter > 0 && `${shorter} min less to answer the next question`,
            off > 0 && `${off} min off the hiding time`,
        ]
            .filter(Boolean)
            .join(" and ") || "nothing taken off"
    );
};

const Question = ({ request, now }: { request: Request; now: number }) => {
    const rules = useStore(houseRules);
    const size = useStore(sizeNow);
    return request.type === "delete" ? (
        <p className="text-[15px]">
            <strong>
                {request.back ? "Take back" : "Delete"} {request.label}?
            </strong>{" "}
            {request.back
                ? "It is no longer asked, and the seekers may change it."
                : "It goes for everyone, with its answer."}
        </p>
    ) : request.type !== "block" ? (
        <p className="text-[15px]">
            <strong>
                {request.name ||
                    (request.by === "hiders"
                        ? "The hiders"
                        : "The seekers")}{" "}
                asks:
            </strong>{" "}
            {(request.type === "rules" &&
                ruleChangeText(rules, request.change, size)) ||
                request.label}
        </p>
    ) : (
        <p className="text-[15px]">
            <strong>
                The seekers say {CLAIM[request.why]}{" "}
                {Math.max(0, Math.round((now - request.since) / MINUTE))} min
                ago.
            </strong>{" "}
            If you agree: {effectText(request, now)}.
        </p>
    );
};

/** A line under the clock while the other side waits for a yes or no. */
export const RequestPrompt = () => {
    const all = useStore(requests);
    const side = mySide(useStore(hider).enabled);
    const now = useStore(second) || gameNow();

    // Tells the side which asked how it ended
    const states = useRef<Map<string, Request["state"]> | null>(null);
    useEffect(() => {
        const before = states.current;
        states.current = new Map(all.map((r) => [r.id, r.state]));
        if (!before) return;
        for (const { id, state, by, type, label } of all) {
            if (by !== side || before.get(id) !== "open") continue;
            const what =
                type === "delete"
                    ? `Delete ${label}`
                    : type === "block"
                      ? "Your report"
                      : label;
            if (state === "open") continue;
            const agreed = state === "agreed";
            noticeToast(agreed ? Check : Ban, agreed ? "Agreed" : "Declined", {
                detail: what,
            });
        }
    }, [all, side]);

    const waiting = all.filter((r) => r.state === "open" && r.by !== side);
    const next = waiting[0];
    if (!next) return null;
    return (
        <div className="relative z-[1040] shrink-0 border-b border-border bg-card text-card-foreground">
            <div className="mx-auto flex w-full max-w-2xl flex-col gap-1 px-3 py-2">
                <Question request={next} now={now} />
                {waiting.length > 1 && (
                    <p className="text-[13px]">{waiting.length - 1} more</p>
                )}
                <div className="grid grid-cols-2 gap-2">
                    <button
                        type="button"
                        className={primaryClass}
                        onClick={() => agreeRequest(next.id)}
                    >
                        Agree
                    </button>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => declineRequest(next.id)}
                    >
                        Decline
                    </button>
                </div>
            </div>
        </div>
    );
};
