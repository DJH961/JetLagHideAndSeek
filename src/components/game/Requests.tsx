/** What the other side asks for, and what became of my side's requests. */
import { useStore } from "@nanostores/react";
import { useEffect, useRef } from "react";

import { noticeToast } from "@/components/game/NoticeToast";
import { actionClass, primaryClass } from "@/components/hider/styles";
import {
    Ban,
    Check,
    ClipboardCheck,
    Footprints,
    Hourglass,
    MessageCircleQuestion,
    UserX,
} from "@/components/icons";
import { showQuestion } from "@/lib/appearance";
import { questions } from "@/lib/context";
import { formatDistance } from "@/lib/edition";
import { mySide } from "@/lib/game/clock";
import { ruleChangeText } from "@/lib/game/flow";
import {
    asks,
    confirmEntered,
    gameNow,
    houseRules,
    replies,
    requests,
    second,
    sizeNow,
    solo,
    writeRecords,
} from "@/lib/game/ledger";
import type { Request } from "@/lib/game/model";
import {
    agreeRequest,
    declineRequest,
    makeGood,
    withdrawRequest,
} from "@/lib/game/requests";
import { MINUTE } from "@/lib/game/rules";
import { hider } from "@/lib/hider";
import { RANK, topOpen } from "@/lib/topItems";

import { Line, lineAction } from "./Line";
import { Top } from "./Top";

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

/** Who sent it, for people. */
const asker = (request: Request & { name?: string }) =>
    request.name || (request.by === "hiders" ? "The hiders" : "The seekers");

/** What became of a request, in a few words. */
const shortText = (request: Request) =>
    request.type === "delete"
        ? `${request.back ? "Take back" : "Delete"} ${request.label}`
        : request.type === "block"
          ? "Your report"
          : request.label;

/** For the row on top. Never what a change of zone is about. */
const askText = (request: Request) =>
    request.type === "delete"
        ? request.back
            ? "Take one back?"
            : "Delete one?"
        : request.type === "zone"
          ? "Let hiders move?"
          : request.type === "block"
            ? "Seekers report"
            : "Change the rules?";

/** The question to this side, and what it means. */
export const useQuestion = (request: Request | undefined, now: number) => {
    const rules = useStore(houseRules);
    const size = useStore(sizeNow);
    if (!request) return null;
    if (request.type === "delete") {
        return {
            title: `${request.back ? "Take back" : "Delete"} ${request.label}?`,
            detail: request.back
                ? "It is no longer asked, and the seekers may change it."
                : "It goes for everyone, with its answer.",
        };
    }
    if (request.type === "zone") {
        // Not a word about where, nor whether it is the zone or, as in the
        // endgame, the spot
        return {
            title: "The hiders want to change their hiding place",
            detail: "That may be their zone or only their spot. Earlier answers may no longer fit.",
        };
    }
    if (request.type === "block") {
        const ago = Math.max(0, Math.round((now - request.since) / MINUTE));
        return {
            title: `The seekers say ${CLAIM[request.why]} ${ago} min ago`,
            detail: `If you agree: ${effectText(request, now)}.`,
        };
    }
    const change =
        (request.type === "rules" &&
            ruleChangeText(rules, request.change, size)) ||
        request.label;
    return {
        title:
            request.type === "setup"
                ? "Change the set-up?"
                : "Change the rules?",
        detail: `${asker(request)}: ${change}`,
    };
};

/** In the list on top while the other side waits for a yes or no. */
export const RequestPrompt = () => {
    const all = useStore(requests);
    const side = mySide(useStore(hider).enabled);
    const now = useStore(second) || gameNow();

    // Tells the side which asked how it ended
    const states = useRef<Map<string, Request["state"]> | null>(null);
    useEffect(() => {
        const before = states.current;
        const rejected = (r: Request) => `${r.id}-${r.at}`;
        states.current = new Map(
            all.flatMap((r) => [
                [r.id, r.state],
                [rejected(r), r.state],
            ]),
        );
        if (!before) return;
        for (const request of all) {
            if (request.type === "delete" && request.short) {
                if (side === "seekers" && !before.has(rejected(request))) {
                    noticeToast(Ban, "Thermometer rejected", {
                        detail: `${formatDistance({ value: request.short, unit: "meters" })} too short. Travel on.`,
                        sentence: `The hiders rejected the thermometer: it was ${formatDistance({ value: request.short, unit: "meters" })} too short. Travel on from the same start.`,
                    });
                }
                continue;
            }
            if (request.type === "zone" && request.card) {
                if (side === "seekers" && !before.has(request.id)) {
                    noticeToast(Footprints, "Move played", {
                        detail: "The hiders may change their place",
                        autoClose: 10_000,
                        sentence:
                            "The hiders played Move. They may change their hiding place, so earlier answers may no longer fit.",
                    });
                }
                continue;
            }
            const { id, state, by } = request;
            if (by !== side || before.get(id) !== "open") continue;
            const what = shortText(request);
            if (state === "open") continue;
            const agreed = state === "agreed";
            noticeToast(agreed ? Check : Ban, agreed ? "Agreed" : "Declined", {
                detail: what,
            });
        }
    }, [all, side]);

    const $questions = useStore(questions);
    const $replies = useStore(replies);
    const $asks = useStore(asks);
    const gone = useStore(solo);
    // What the seekers entered and the hiders have yet to look at
    const unchecked =
        side === "hiders"
            ? $replies.find(
                  (r) => r.entered && $questions.some((q) => q.key === r.key),
              )
            : undefined;
    const open = all.filter((r) => r.state === "open");
    const waiting = open.filter((r) => r.by !== side);
    const next = waiting[0];
    const mine = open.find(
        (r) => r.by === side && (r.type === "zone" || r.type === "setup"),
    );
    const question = useQuestion(next, now);
    const label = $asks.find((a) => a.key === unchecked?.key)?.label;
    return (
        <>
            {gone && (
                <>
                    <Top
                        id="solo"
                        rank={RANK.note}
                        Icon={UserX}
                        text={
                            gone.absent === side
                                ? "They play without you"
                                : `Without the ${gone.absent}`
                        }
                        quiet
                    />
                    <Line
                        id="solo"
                        Icon={UserX}
                        title={
                            gone.absent === side
                                ? "The others are playing without you"
                                : `Playing without the ${gone.absent}`
                        }
                        detail={
                            gone.absent === side
                                ? undefined
                                : "Requests count as agreed"
                        }
                        action={
                            <button
                                type="button"
                                className={lineAction}
                                onClick={() =>
                                    writeRecords(
                                        { "q:solo": null },
                                        { soon: true },
                                    )
                                }
                            >
                                {gone.absent === side
                                    ? "I am back"
                                    : "They are back"}
                            </button>
                        }
                    />
                </>
            )}
            {next && question && (
                <>
                    <Top
                        id="request"
                        rank={RANK.request}
                        Icon={MessageCircleQuestion}
                        text={askText(next)}
                        end={
                            waiting.length > 1
                                ? `+${waiting.length - 1}`
                                : undefined
                        }
                        tone="ask"
                        about={waiting.map((r) => `${r.id}-${r.at}`)}
                    />
                    <Line
                        id="request"
                        Icon={MessageCircleQuestion}
                        tone="ask"
                        title={question.title}
                        detail={question.detail}
                        end={
                            waiting.length > 1 && (
                                <span className="text-[13px] font-normal">
                                    {waiting.length - 1} more
                                </span>
                            )
                        }
                    >
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => declineRequest(next.id)}
                        >
                            Decline
                        </button>
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={() => agreeRequest(next.id)}
                        >
                            Agree
                        </button>
                    </Line>
                </>
            )}
            {unchecked && (
                <>
                    <Top
                        id="check"
                        rank={RANK.check}
                        Icon={ClipboardCheck}
                        text="Check an answer"
                        tone="ask"
                        about={[`${unchecked.key}-${unchecked.at}`]}
                    />
                    <Line
                        id="check"
                        Icon={ClipboardCheck}
                        tone="ask"
                        title={`Is "${unchecked.label}" right?`}
                        detail={`The seekers entered it${label ? ` for ${label}` : ""}`}
                    >
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => {
                                topOpen.set(false);
                                showQuestion(unchecked.key, "questions");
                            }}
                        >
                            Open question
                        </button>
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={() => confirmEntered(unchecked.key)}
                        >
                            Yes, it is right
                        </button>
                    </Line>
                </>
            )}
            {mine && (
                <>
                    <Top
                        id="mine"
                        rank={RANK.note}
                        Icon={Hourglass}
                        text="Waiting for a yes"
                        quiet
                    />
                    <Line
                        id="mine"
                        Icon={Hourglass}
                        title={`Waiting for the ${side === "hiders" ? "seekers" : "hiders"}`}
                        detail={shortText(mine)}
                        action={
                            <button
                                type="button"
                                className={lineAction}
                                onClick={() => withdrawRequest(mine.id)}
                            >
                                Withdraw
                            </button>
                        }
                    />
                </>
            )}
        </>
    );
};
