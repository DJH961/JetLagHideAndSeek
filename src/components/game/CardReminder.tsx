import { useStore } from "@nanostores/react";
import { CircleSlash } from "lucide-react";
import { atom } from "nanostores";
import { useEffect, useMemo, useRef, useState } from "react";

import { RulesIcon } from "@/components/curses/RulesIcon";
import { DeckDraw } from "@/components/deck/DeckDraw";
import { noticeToast } from "@/components/game/NoticeToast";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { currentPosition, pickOnMap } from "@/components/hider/useStationList";
import { Sheet } from "@/components/share/parts";
import { cardEffect } from "@/lib/game/curseEffects";
import { extraCards, HAND_LIMIT } from "@/lib/game/hand";
import {
    dealtBy,
    deckNow,
    drawForQuestion,
    handLimit,
    usesDeck,
    watchDealing,
} from "@/lib/game/hiderDeck";
import {
    asks,
    confirmDrawn,
    curses,
    gameClock,
    houseRules,
    replies,
    sentReplies,
} from "@/lib/game/ledger";
import {
    type Ask,
    cardsFor,
    DEFAULT_RULES,
    type GameClock,
    type HouseRules,
    isLate,
    type Reply,
} from "@/lib/game/model";
import { hider, hidesLocation } from "@/lib/hider";
import { setSpot, SPOT_FRESH_MS } from "@/lib/hiderController";
import { endgame } from "@/lib/share/endgame";
import { roundCount } from "@/lib/share/gameEvents";
import { room } from "@/lib/share/roomSession";

import { CardCount, PlayingCards } from "./CardCount";

type Cards = NonNullable<ReturnType<typeof cardsFor>>;

/** Replies whose cards nobody has confirmed yet, oldest question first. */
export const cardsDue = (
    list: Ask[],
    sent: Reply[],
    clock: GameClock | null,
    rules: HouseRules = DEFAULT_RULES,
) =>
    list.flatMap((ask) => {
        const reply = sent.find((r) => r.key === ask.key);
        if (!reply || reply.drawnAt) return [];
        const cards = cardsFor(
            ask,
            reply,
            clock,
            reply.at,
            rules,
            cardEffect(ask),
        );
        return cards ? [{ key: ask.key, label: ask.label, cards }] : [];
    });

/** Why a reply gives no cards; null when it does. */
export const noCardsReason = (
    ask: Ask,
    reply: Reply,
    clock: GameClock | null,
    rules: HouseRules = DEFAULT_RULES,
) => {
    if (reply.reward) return null;
    if (reply.outcome === "veto") return "you vetoed it";
    // They come with the answer to the new question
    if (reply.outcome === "randomize") return null;
    return rules.noCards !== false && isLate(ask, reply, clock, reply.at)
        ? "the answer was late"
        : (cardEffect(ask).none ?? null);
};

export const drawText = ({ draw, keep }: Cards) =>
    `Draw ${draw} ${draw === 1 ? "card" : "cards"}, keep ${keep}`;

/** For a question asked again; empty the first time. */
export const repeatText = ({ times }: Cards) =>
    times < 2
        ? ""
        : `Do that ${times === 2 ? "twice" : `${times} times`}, one after the other.`;

/** Empty unless this phone is a hider's in a room, or deals the cards. */
const useHiderReplies = () => {
    const hiding = useStore(hider).enabled;
    const inRoom = !!useStore(room);
    const clock = useStore(gameClock);
    const dealt = useStore(usesDeck);
    // Another hider's phone deals, and reminds its owner
    const elsewhere = useStore(dealtBy) !== null;
    const sent = useStore(sentReplies);
    const mine = hiding && !elsewhere && (inRoom || (dealt && !!clock));
    return useMemo(() => (mine ? sent : []), [mine, sent]);
};

const useCardsDue = () => {
    useStore(curses);
    const sent = useHiderReplies();
    const list = useStore(asks);
    const clock = useStore(gameClock);
    const rules = useStore(houseRules);
    return cardsDue(list, sent, clock, rules);
};

/** Put off with "Later": no sheet, only the line. */
const postponed = atom<number[]>([]);

/** What is left of a postponed reminder, for one question or for all. */
export const CardsLine = ({ askKey }: { askKey?: number }) => {
    const due = useCardsDue().filter(
        (d) => askKey === undefined || d.key === askKey,
    );
    const dealt = useStore(usesDeck);
    const deck = useStore(deckNow);
    const limit = useStore(handLimit);
    const busy = dealt && !!deck && (!!deck.offer || deck.hand.length > limit);
    return due.map(({ key, label, cards }) => (
        <div
            key={key}
            className="flex items-center justify-between gap-2 rounded-md border border-primary p-2"
        >
            <div className="flex min-w-0 flex-col items-start">
                <CardCount cards={cards} />
                <p className="break-words text-[13px]">{label}</p>
            </div>
            <button
                type="button"
                className={actionClass}
                disabled={busy}
                onClick={() =>
                    dealt
                        ? drawForQuestion(key, label, cards)
                        : confirmDrawn(key)
                }
            >
                {dealt ? "Draw" : "Drawn"}
            </button>
        </div>
    ));
};

/** Says once, when a reply arrives, that it gives no cards. */
const useNoCardsNotice = () => {
    const sent = useStore(sentReplies);
    const hiding = useStore(hider).enabled;
    const inRoom = !!useStore(room);
    const list = useStore(asks);
    const clock = useStore(gameClock);
    const rules = useStore(houseRules);
    /** Replies from before the page was opened stay quiet. */
    const seen = useRef<Set<number> | null>(null);

    useEffect(() => {
        const before = seen.current;
        seen.current = new Set(sent.map((r) => r.key));
        if (!before || !hiding || !inRoom) return;
        for (const reply of sent) {
            const ask = list.find((a) => a.key === reply.key);
            if (before.has(reply.key) || !ask) continue;
            const reason = noCardsReason(ask, reply, clock, rules);
            if (reason) {
                noticeToast(CircleSlash, "No cards", {
                    detail: reason,
                    toastId: `no-cards-${reply.key}`,
                });
            }
        }
    }, [sent]);
};

function DrawSheet() {
    const due = useCardsDue();
    const later = useStore(postponed);
    const extra = useStore(extraCards);
    const next = due.find((d) => !later.includes(d.key));
    useNoCardsNotice();
    const list = useStore(asks);
    const answered = useStore(replies);
    const dealt = useStore(usesDeck);
    useEffect(watchDealing, []);
    // Not over an answer being picked or a photo being chosen; the line on
    // the card says it meanwhile
    const answering = list.some((a) => !answered.some((r) => r.key === a.key));
    const putOff = () => next && postponed.set([...postponed.get(), next.key]);
    if (dealt) {
        return (
            <DeckDraw
                due={due}
                next={answering ? undefined : next}
                onLater={putOff}
            />
        );
    }
    if (!next || answering) return null;

    return (
        <Sheet key={next.key} label="Draw your cards" onDismiss={putOff}>
            <p className="text-[13px] text-muted-foreground">{next.label}</p>
            <div className="flex items-center gap-1">
                <h2 className="min-w-0 flex-1 text-2xl font-bold">
                    {drawText(next.cards)}
                </h2>
                <RulesIcon section="cards" />
            </div>
            <div className="flex justify-center">
                <PlayingCards cards={next.cards} large />
            </div>
            {next.cards.times > 1 && (
                <p className="text-[15px]">{repeatText(next.cards)}</p>
            )}
            {extra > 0 && (
                <p className="text-[13px] text-muted-foreground">
                    You can hold {HAND_LIMIT + extra} cards.
                </p>
            )}
            <button
                type="button"
                className={primaryClass}
                onClick={() => confirmDrawn(next.key)}
            >
                {next.cards.draw * next.cards.times === 1
                    ? "I have drawn it"
                    : "I have drawn them"}
            </button>
            <button type="button" className={actionClass} onClick={putOff}>
                Later
            </button>
        </Sheet>
    );
}

/** The round and station for which the question was already put. */
let spotAsked = "";

function EndgameSpotPrompt() {
    const near = useStore(endgame).length > 0;
    const { enabled, station, spot, endgame: mode } = useStore(hider);
    const hidden = useStore(hidesLocation);
    const [open, setOpen] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);

    useEffect(() => {
        if (hidden || !near || !enabled || !station || mode === "off") return;
        const key = `${roundCount.get()}:${station.id}`;
        if (spotAsked === key) return;
        spotAsked = key;
        if (!spot || Date.now() - spot.updatedAt > SPOT_FRESH_MS) {
            setOpen(true);
        }
    }, [near, enabled, station?.id, mode, hidden]);

    if (!open || hidden) return null;
    const close = () => setOpen(false);
    const useGps = async () => {
        setProblem(null);
        try {
            const here = await currentPosition();
            setSpot(here.lat, here.lng);
            close();
        } catch (e) {
            setProblem((e as Error).message);
        }
    };

    return (
        <Sheet label="Where exactly are you?" onDismiss={close}>
            <h2 className="text-[17px] font-semibold">
                The endgame started. Where exactly are you?
            </h2>
            <p className="text-[15px]">
                {spot
                    ? `Your spot was set ${Math.floor((Date.now() - spot.updatedAt) / 60_000)} min ago.`
                    : "Your spot is not set."}{" "}
                Answers now count from it. It stays on this phone.
            </p>
            {problem && (
                <p role="alert" className="text-[15px] font-semibold">
                    {problem}
                </p>
            )}
            <button type="button" className={primaryClass} onClick={useGps}>
                Use GPS
            </button>
            <button
                type="button"
                className={actionClass}
                onClick={() => {
                    close();
                    pickOnMap("Tap where you are", setSpot);
                }}
            >
                Tap on the map
            </button>
            {spot && (
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => {
                        setSpot(spot.lat, spot.lng);
                        close();
                    }}
                >
                    My spot is still right
                </button>
            )}
            <button type="button" className={actionClass} onClick={close}>
                Later
            </button>
        </Sheet>
    );
}

/** Reminds hiders to draw their cards after an answer. */
export const CardReminder = () => (
    <>
        <DrawSheet />
        <EndgameSpotPrompt />
    </>
);
