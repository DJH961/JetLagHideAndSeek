/** One photo question in the question list, for both sides. */
import { useStore } from "@nanostores/react";
import { Camera, ChevronDown, ChevronUp, Dices } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "react-toastify";

import { CardsLine } from "@/components/game/CardReminder";
import { Countdown } from "@/components/game/Countdown";
import { ProposePenalty } from "@/components/game/ProposePenalty";
import { ReplyActions } from "@/components/game/ReplyActions";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { RulebookButton } from "@/components/rulebook/Rulebook";
import { catalog, drawRandom, listQuestions } from "@/lib/game/catalog";
import {
    askPhoto,
    asks,
    gameClock,
    gameNow,
    houseRules,
    queue,
    replies,
    second,
    sizeNow,
    takeBackPhoto,
    withdrawReply,
} from "@/lib/game/ledger";
import {
    type Ask,
    isLate,
    isRevealed,
    type Outcome,
    type Reply,
} from "@/lib/game/model";
import { ruleOfSubject } from "@/lib/game/photoRules";
import { clearDrafts } from "@/lib/game/photos";
import { hider } from "@/lib/hider";
import { cn } from "@/lib/utils";

import { Compose } from "./Compose";
import { Conditions } from "./Conditions";
import { Pictures } from "./Pictures";
import { clockTime } from "./util";

const OUTCOME: Record<Outcome, string> = {
    answered: "Photo received",
    cannot: "The hiders cannot answer this",
    veto: "Vetoed",
    randomize: "Randomized",
};

/** `sent` for pictures; an answer by another app says so itself. */
const headline = (reply: Reply, sent: string) =>
    reply.outcome === "answered"
        ? (reply.label ?? sent)
        : OUTCOME[reply.outcome];

const Folded = ({ ask }: { ask: Ask }) => {
    const rule = ruleOfSubject(ask.subject);
    if (!rule) return null;
    return (
        <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-[15px] underline underline-offset-4">
                What the photo must show
            </summary>
            <Conditions rule={rule} />
        </details>
    );
};

/** Seekers, after a randomize: another photo question takes its place. */
const Redraw = ({ ask, reply }: { ask: Ask; reply: Reply }) => {
    const $asks = useStore(asks);
    const $queue = useStore(queue);
    const drawn =
        !!$queue?.photo ||
        $asks.some((a) => a.type === "photo" && a.at >= reply.at);
    if (drawn) return null;
    const draw = () => {
        const drawn = drawRandom(
            "photo",
            // Which photos there are does not depend on the edition
            listQuestions(catalog("metric", sizeNow.get()), {
                asks: asks.get(),
                replies: replies.get(),
                rules: houseRules.get(),
                now: gameNow(),
            }),
            ask.subject,
        );
        if (!drawn) {
            toast.info("No other photo question is left.");
            return;
        }
        const done = askPhoto(drawn.subject, drawn.label);
        toast.info(
            done === "queued"
                ? `${drawn.name}: will be asked as soon as allowed.`
                : `Asked: ${drawn.name}`,
        );
    };
    return (
        <button type="button" className={primaryClass} onClick={draw}>
            <Dices aria-hidden className="size-5" />
            Draw a random photo question
        </button>
    );
};

const Seekers = ({ ask, reply }: { ask: Ask; reply: Reply | undefined }) => {
    const rules = useStore(houseRules);
    const clock = useStore(gameClock);

    if (!reply) {
        return (
            <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[15px] font-semibold">
                        Waiting for the hiders
                    </p>
                    <Countdown askKey={ask.key} />
                </div>
                <Folded ask={ask} />
                <button
                    type="button"
                    className={cn(actionClass, "self-start font-normal")}
                    onClick={() => takeBackPhoto(ask.key)}
                >
                    Take back
                </button>
            </>
        );
    }
    return (
        <>
            <p className="text-[15px] font-semibold">
                {headline(reply, OUTCOME.answered)}
            </p>
            {isLate(ask, reply, clock, reply.at) && (
                <p className="text-[13px]">
                    Answered late: no cards for the hiders.
                </p>
            )}
            {reply.outcome === "veto" && (
                <p className="text-[13px]">
                    {rules.veto === "block"
                        ? "This question is blocked for the rest of the round."
                        : "You may ask it again, at twice the cost."}
                </p>
            )}
            {reply.outcome === "randomize" && (
                <Redraw ask={ask} reply={reply} />
            )}
            {!!reply.photos?.length && <Pictures photos={reply.photos} />}
            <Folded ask={ask} />
            {reply.outcome === "answered" && (
                <ProposePenalty
                    askKey={ask.key}
                    reason="Photo does not follow the rules"
                />
            )}
        </>
    );
};

const Hiders = ({
    ask,
    reply,
    revealed,
}: {
    ask: Ask;
    reply: Reply | undefined;
    revealed: boolean;
}) => {
    const [changing, setChanging] = useState(false);
    const rule = ruleOfSubject(ask.subject);

    if (!reply || (changing && !revealed)) {
        return (
            <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[15px] font-semibold">
                        Send a photo
                        {ask.cost > 1 && ` (asked again, cards ${ask.cost}x)`}
                    </p>
                    <Countdown askKey={ask.key} />
                </div>
                {rule && <Conditions rule={rule} />}
                <Compose
                    askKey={ask.key}
                    selfie={rule?.id === "you"}
                    onSent={() => setChanging(false)}
                />
                <ReplyActions askKey={ask.key} />
            </>
        );
    }
    return (
        <>
            <p className="text-[15px] font-semibold">
                {reply.outcome === "answered"
                    ? headline(reply, "Photo sent")
                    : {
                          cannot: "You answered: I cannot answer",
                          veto: "You played a veto",
                          randomize: "You played randomize",
                      }[reply.outcome]}
            </p>
            {!!reply.photos?.length && <Pictures photos={reply.photos} />}
            {!revealed && (
                <>
                    <p className="text-[13px]">
                        The seekers see it at {clockTime(reply.revealAt)}.
                    </p>
                    <button
                        type="button"
                        className={cn(actionClass, "self-start font-normal")}
                        onClick={() => {
                            if (reply.outcome === "answered") {
                                setChanging(true);
                            } else {
                                withdrawReply(ask.key);
                            }
                        }}
                    >
                        Change
                    </button>
                </>
            )}
        </>
    );
};

export const PhotoCard = ({ askKey }: { askKey: number }) => {
    const all = useStore(asks);
    const reply = useStore(replies).find((r) => r.key === askKey);
    const hiding = useStore(hider).enabled;
    const now = useStore(second);
    const [chosen, setChosen] = useState<boolean | null>(null);
    const ask = all.find((a) => a.key === askKey);
    const revealed = isRevealed(reply, Math.max(now, gameNow()));

    useEffect(() => {
        // Nothing can be changed any more
        if (hiding && revealed) clearDrafts(askKey);
    }, [hiding, revealed, askKey]);

    if (!ask || ask.type !== "photo") return null;

    // Seekers learn nothing of a held back reply
    const known = hiding || revealed ? reply : undefined;
    const name = ruleOfSubject(ask.subject)?.name ?? ask.label;
    const collapsed = !!known && !(chosen ?? all.at(-1)?.key === askKey);
    const status = known
        ? headline(known, hiding ? "Photo sent" : OUTCOME.answered)
        : "Waiting for answer";

    return (
        <section
            className={cn(
                "relative mx-2 overflow-hidden rounded-md border border-border bg-card text-left text-foreground",
                collapsed ? "my-1" : "my-1.5",
            )}
        >
            <button
                type="button"
                aria-expanded={!collapsed}
                disabled={!known}
                onClick={() => setChosen(collapsed)}
                className="flex min-h-11 w-full items-center gap-2 px-2 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
                <Camera aria-hidden className="size-5 shrink-0" />
                <span className="min-w-0 flex-1 break-words">
                    <span className="block text-[15px] font-semibold leading-tight">
                        Photo: {name}
                    </span>
                    {collapsed && (
                        <span className="block text-[13px] text-muted-foreground">
                            {status}
                        </span>
                    )}
                </span>
                {known &&
                    (collapsed ? (
                        <ChevronDown aria-hidden className="size-5 shrink-0" />
                    ) : (
                        <ChevronUp aria-hidden className="size-5 shrink-0" />
                    ))}
            </button>
            {hiding && (
                <div className="px-2 pb-2 empty:hidden">
                    <CardsLine askKey={askKey} />
                </div>
            )}
            {!collapsed && (
                <div className="flex flex-col gap-2 px-2 pb-2">
                    {hiding ? (
                        <Hiders ask={ask} reply={reply} revealed={revealed} />
                    ) : (
                        <Seekers ask={ask} reply={known} />
                    )}
                    <RulebookButton
                        section="photo"
                        className="self-start font-normal"
                    />
                </div>
            )}
        </section>
    );
};
