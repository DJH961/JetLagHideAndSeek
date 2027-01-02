/** One photo question in the question list, for both sides. */
import { useStore } from "@nanostores/react";
import { useEffect, useRef, useState } from "react";

import { Disc } from "@/components/cards/Disc";
import { TrickMark } from "@/components/curses/TrickMark";
import { CardsLine } from "@/components/game/CardReminder";
import { Countdown } from "@/components/game/Countdown";
import { DeleteQuestion } from "@/components/game/DeleteQuestion";
import { DieLine } from "@/components/game/DieLine";
import { PhotoEndgameFlag } from "@/components/game/EndgameFlag";
import { Instead, RandomizedFlag } from "@/components/game/Instead";
import { LateClock } from "@/components/game/LateClock";
import { Arrival, NotSent, useDelivery } from "@/components/game/NotSent";
import { LateProof, ProofThumb } from "@/components/game/PlayedProof";
import { ProposePenalty } from "@/components/game/ProposePenalty";
import { RandomDraw } from "@/components/game/RandomDraw";
import { ReplyActions } from "@/components/game/ReplyActions";
import { SendingBar } from "@/components/game/SendingBar";
import { UndoReply, useReplyUndo } from "@/components/game/Undo";
import { isPlayed, PlayedStamp, PlayedWord } from "@/components/game/VetoStamp";
import { actionClass } from "@/components/hider/styles";
import { BookOpen, ChevronDown, ChevronUp } from "@/components/icons";
import { PatternFill } from "@/components/PatternFill";
import { entryIcon, SubjectTile } from "@/components/SubjectTile";
import { focusedQuestion, panel } from "@/lib/appearance";
import {
    asks,
    gameClock,
    gameNow,
    hidesAlone,
    houseRules,
    replies,
    replyStart,
    second,
    withdrawReply,
} from "@/lib/game/ledger";
import {
    type Ask,
    isLate,
    isRevealed,
    type Outcome,
    type Reply,
    undoMs,
} from "@/lib/game/model";
import { nameOfAsk, ruleOfSubject } from "@/lib/game/photoRules";
import {
    clearDrafts,
    drafts,
    isOwnPhoto,
    restoreDrafts,
} from "@/lib/game/photos";
import { RANDOM_PHOTO } from "@/lib/game/randomSpot";
import { useSending } from "@/lib/game/sending";
import { hider } from "@/lib/hider";
import { numbers } from "@/lib/numbering";
import { patternInk } from "@/lib/questionStyle";
import { room } from "@/lib/share/roomSession";
import { useQuestionStyle } from "@/lib/useQuestionStyle";
import { cn } from "@/lib/utils";

import { Compose } from "./Compose";
import { Musts, PhotoRules } from "./Conditions";
import { Pictures, useObjectUrl } from "./Pictures";
import { RandomSpot } from "./RandomSpot";
import { clockTime } from "./util";

const rowClass = "flex flex-wrap gap-2 empty:hidden [&>button]:flex-1";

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

const DeletePhoto = ({ askKey }: { askKey: number }) => {
    const number = useStore(numbers).get(askKey);
    return (
        <DeleteQuestion
            questionKey={askKey}
            name={`photo question ${number ?? ""}`.trim()}
            className={cn(actionClass, "text-[13px] font-normal")}
        />
    );
};

const Seekers = ({ ask, reply }: { ask: Ask; reply: Reply | undefined }) => {
    const rules = useStore(houseRules);
    const clock = useStore(gameClock);
    const number = useStore(numbers).get(ask.key);
    const sending = useSending("ask", ask.key);

    if (!reply) {
        return (
            <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[15px] font-semibold">
                        {sending ? (
                            "Waiting for the hiders"
                        ) : (
                            <NotSent keys={[`q:ask-${ask.key}`]}>
                                Waiting for the hiders
                                <Arrival what="ask" askKey={ask.key} />
                            </NotSent>
                        )}
                    </p>
                    <Countdown askKey={ask.key} />
                </div>
                {!reply && <LateClock askKey={ask.key} />}
                <div className={rowClass}>
                    <DeleteQuestion
                        questionKey={ask.key}
                        name="this photo question"
                        back
                        className={cn(actionClass, "text-[13px]")}
                    />
                </div>
            </>
        );
    }
    return (
        <>
            <TrickMark askKey={ask.key} />
            {isPlayed(reply.outcome) ? (
                <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                        <PlayedStamp
                            askKey={ask.key}
                            outcome={reply.outcome}
                            subject={ask.subject}
                        />
                    </div>
                    <ProofThumb askKey={ask.key} />
                </div>
            ) : (
                <p className="text-[15px] font-semibold">
                    {headline(reply, OUTCOME.answered)}
                </p>
            )}
            {isLate(ask, reply, clock, reply.at) && (
                <p className="text-[13px]">
                    {rules.noCards === true
                        ? "Answered late: no cards for the hiders."
                        : "Answered late."}
                </p>
            )}
            {reply.outcome === "randomize" && <RandomDraw askKey={ask.key} />}
            {!!reply.photos?.length && <Pictures photos={reply.photos} />}
            <div className={rowClass}>
                {reply.outcome === "answered" && (
                    <ProposePenalty
                        askKey={ask.key}
                        reason={`Question ${number}: photo does not follow the rules`}
                    />
                )}
                <DeletePhoto askKey={ask.key} />
            </div>
        </>
    );
};

/** Pictures which were chosen, but not sent in the app. */
const KeptPhotos = ({ askKey }: { askKey: number }) => {
    const list = useStore(drafts)[askKey] ?? [];
    useEffect(() => {
        void restoreDrafts(askKey, false);
    }, [askKey]);
    if (!list.length) return null;
    return (
        <div className="flex flex-col gap-1">
            <ul className="flex gap-2">
                {list.map((draft) => (
                    <KeptPhoto key={draft.id} blob={draft.blob} />
                ))}
            </ul>
            <p className="text-[13px] text-muted-foreground">
                Saved on this phone only.
            </p>
        </div>
    );
};

const KeptPhoto = ({ blob }: { blob: Blob }) => {
    const url = useObjectUrl(blob);
    return (
        <li className="min-w-0 flex-1 overflow-hidden rounded-md border border-border">
            {url && (
                <img
                    src={url}
                    alt="Your photo"
                    className="max-h-48 w-full object-contain"
                />
            )}
        </li>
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
    const alone = !useStore(room);
    const { photos } = useStore(houseRules);
    const rule = ruleOfSubject(ask.subject, photos);
    const undo = useReplyUndo(ask.key);
    const delivery = useDelivery(`q:reply-${ask.key}`);
    const sending = useSending("reply", ask.key);
    const newest = useStore(asks).at(-1)?.key === ask.key;

    if (!reply || (changing && !revealed)) {
        return (
            <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[15px] font-semibold">
                        {alone ? "Take a photo" : "Send a photo"}
                        {ask.cost > 1 && ` (asked again, cards ${ask.cost}x)`}
                    </p>
                    <Countdown askKey={ask.key} />
                </div>
                {!reply && <LateClock askKey={ask.key} />}
                {rule && <Musts rule={rule} />}
                {rule?.id === RANDOM_PHOTO && <RandomSpot askKey={ask.key} />}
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
                    ? headline(
                          reply,
                          delivery === "sent" && !sending && !alone
                              ? "Photo sent"
                              : "Your photo",
                      )
                    : {
                          cannot: "You answered: I cannot answer",
                          veto: "You played a veto",
                          randomize: "You played randomize",
                      }[reply.outcome]}
            </p>
            {reply.outcome === "randomize" && <RandomDraw askKey={ask.key} />}
            <ProofThumb askKey={ask.key} />
            <LateProof askKey={ask.key} />
            {!sending && (
                <NotSent keys={[`q:reply-${ask.key}`]}>
                    {newest && <Arrival what="reply" askKey={ask.key} />}
                </NotSent>
            )}
            {reply.photos?.length ? (
                <>
                    <Pictures photos={reply.photos} />
                    {reply.photos.some(isOwnPhoto) && (
                        <p className="text-[13px] text-muted-foreground">
                            Saved on this phone. Tap it to share or save it.
                        </p>
                    )}
                </>
            ) : (
                <KeptPhotos askKey={ask.key} />
            )}
            {!revealed && (
                <p className="text-[13px]">
                    The seekers see it at the deadline,{" "}
                    {clockTime(reply.revealAt)}.
                </p>
            )}
            <div className="flex gap-2 empty:hidden">
                {undo > 0 && (
                    <UndoReply
                        askKey={ask.key}
                        seconds={undo}
                        className={actionClass}
                    />
                )}
                {revealed && <DeletePhoto askKey={ask.key} />}
                {!revealed && !undo && (
                    <button
                        type="button"
                        className={cn(actionClass, "font-normal")}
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
                )}
            </div>
        </>
    );
};

export const PhotoCard = ({ askKey }: { askKey: number }) => {
    const all = useStore(asks);
    const reply = useStore(replies).find((r) => r.key === askKey);
    const hiding = useStore(hider).enabled;
    const alone = useStore(hidesAlone);
    const now = useStore(second);
    const [chosen, setChosen] = useState<boolean | null>(null);
    const ask = all.find((a) => a.key === askKey);
    const number = useStore(numbers).get(askKey) ?? 0;
    const [ruled, setRuled] = useState(false);
    const [highlighted, setHighlighted] = useState(false);
    const root = useRef<HTMLElement>(null);
    const revealed = isRevealed(reply, Math.max(now, gameNow()));

    const rules = useStore(houseRules);
    // The chosen pictures stay while the reply can still be taken back
    const final =
        revealed &&
        !!reply &&
        Math.max(now, gameNow()) >= replyStart(reply) + undoMs(rules);

    const sentAny = !!reply?.photos?.length;

    useEffect(() => {
        // Nothing can be changed any more. What was not sent stays here
        if (hiding && final && sentAny) clearDrafts(askKey);
    }, [hiding, final, sentAny, askKey]);

    // Set by tapping its chip on the map, its timer or a notice
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout>;
        let later: ReturnType<typeof setTimeout>;
        const react = (key: number | null) => {
            if (key !== askKey) return;
            // `showQuestion` sets the panel right after the question
            later = setTimeout(() => {
                if (panel.get() === "map") return;
                setChosen(true);
                setHighlighted(true);
                clearTimeout(timer);
                timer = setTimeout(() => setHighlighted(false), 1600);
                requestAnimationFrame(() =>
                    root.current?.scrollIntoView({ block: "start" }),
                );
            });
        };
        react(focusedQuestion.get());
        const unlisten = focusedQuestion.listen(react);
        return () => {
            unlisten();
            clearTimeout(timer);
            clearTimeout(later);
        };
    }, [askKey]);

    const style = useQuestionStyle("photo");
    const unsent =
        useDelivery(`q:${hiding ? "reply" : "ask"}-${askKey}`) === "unsent";

    if (!ask || ask.type !== "photo") return null;

    // Seekers learn nothing of a held back reply
    const known = hiding || revealed ? reply : undefined;
    const name = nameOfAsk(ask);
    const collapsed = !!known && !(chosen ?? all.at(-1)?.key === askKey);
    const status = unsent
        ? "Not sent yet, no connection"
        : known
          ? headline(
                known,
                alone ? "Your photo" : hiding ? "Photo sent" : OUTCOME.answered,
            )
          : "Waiting for answer";

    return (
        <section
            ref={root}
            className={cn(
                "relative mx-2 scroll-mt-2 overflow-hidden rounded-md border border-border bg-card text-left text-foreground",
                collapsed ? "my-1" : "my-1.5",
                highlighted && "ring-2 ring-ring",
            )}
        >
            <div
                className="relative flex"
                style={
                    collapsed
                        ? undefined
                        : { backgroundColor: style.fill, color: style.ink }
                }
            >
                {!collapsed && (
                    <PatternFill
                        pattern={style.pattern}
                        ink={patternInk(style)}
                    />
                )}
                <SendingBar what="ask" askKey={askKey} />
                <SendingBar what="reply" askKey={askKey} />
                <button
                    type="button"
                    aria-expanded={!collapsed}
                    disabled={!known}
                    onClick={() => setChosen(collapsed)}
                    className="relative flex min-h-11 min-w-0 flex-1 items-center gap-2 px-2 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                    <Disc number={number} kind="photo" />
                    <SubjectTile
                        kind="photo"
                        icon={entryIcon({
                            type: "photo",
                            subject: ask.subject,
                        })}
                        onBand={!collapsed}
                        className="size-[34px]"
                    />
                    <span className="min-w-0 flex-1 break-words">
                        {collapsed ? (
                            <span className="block text-[13px] font-semibold">
                                Photo: {name}
                            </span>
                        ) : (
                            <>
                                <span className="block font-show text-[14px] leading-tight max-[359px]:text-[13px]">
                                    Photo
                                </span>
                                <span className="block text-[15px] font-semibold leading-tight">
                                    {name}
                                </span>
                                <span className="block text-xs">
                                    <PhotoEndgameFlag askKey={askKey} />
                                    <RandomizedFlag askKey={askKey} />
                                </span>
                            </>
                        )}
                        {collapsed && (
                            <span className="block text-xs text-muted-foreground">
                                <PhotoEndgameFlag askKey={askKey} />
                                <RandomizedFlag askKey={askKey} />
                                {known && isPlayed(known.outcome) ? (
                                    <PlayedWord outcome={known.outcome} />
                                ) : (
                                    status
                                )}
                            </span>
                        )}
                    </span>
                    {known &&
                        (collapsed ? (
                            <ChevronDown
                                aria-hidden
                                className="size-5 shrink-0"
                            />
                        ) : (
                            <ChevronUp
                                aria-hidden
                                className="size-5 shrink-0"
                            />
                        ))}
                </button>
                {!collapsed && (
                    <button
                        type="button"
                        aria-expanded={ruled}
                        aria-label="Photo rules"
                        onClick={() => setRuled(!ruled)}
                        className={cn(
                            "relative flex size-11 shrink-0 items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                            ruled && "bg-accent text-accent-foreground",
                        )}
                    >
                        <BookOpen aria-hidden className="size-5" />
                    </button>
                )}
            </div>
            {hiding && (
                <div className="px-2 pb-2 empty:hidden">
                    <CardsLine askKey={askKey} />
                </div>
            )}
            {!collapsed && (
                <div className="flex flex-col gap-2 px-2 pb-2 pt-2">
                    {ruled && (
                        <PhotoRules
                            rule={ruleOfSubject(ask.subject, rules.photos)}
                            musts={!hiding || !!reply}
                        />
                    )}
                    <DieLine askKey={askKey} />
                    {hiding ? (
                        <Hiders ask={ask} reply={reply} revealed={revealed} />
                    ) : (
                        <Seekers ask={ask} reply={known} />
                    )}
                    <Instead askKey={askKey} />
                </div>
            )}
        </section>
    );
};
