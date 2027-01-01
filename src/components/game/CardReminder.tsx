import { useStore } from "@nanostores/react";
import { atom } from "nanostores";
import { useEffect, useMemo, useRef, useState } from "react";

import { DieInput } from "@/components/curses/Die";
import { RulesIcon } from "@/components/curses/RulesIcon";
import { DeckDraw } from "@/components/deck/DeckDraw";
import { noticeToast } from "@/components/game/NoticeToast";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { CircleSlash, Dices } from "@/components/icons";
import { Sheet } from "@/components/share/parts";
import { Pair } from "@/components/tabs/parts";
import { cardEffect } from "@/lib/game/curseEffects";
import { HAND_LIMIT, realHandLimit } from "@/lib/game/hand";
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
    ownReplies,
    replies,
    rollFortuna,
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
import { hider } from "@/lib/hider";
import { sendings } from "@/lib/share/handshake";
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
        const effect = cardEffect(ask);
        const cards = cardsFor(ask, reply, clock, reply.at, rules, effect);
        const due = { key: ask.key, label: ask.label, cards: cards! };
        const roll = effect.die && reply.die === undefined;
        return cards ? [{ ...due, ...(roll && { die: true }) }] : [];
    });

/** Why a reply gives no cards; null when it does. */
export const noCardsReason = (
    ask: Ask,
    reply: Reply,
    clock: GameClock | null,
    rules: HouseRules = DEFAULT_RULES,
) => {
    if (reply.reward) return null;
    if (reply.outcome === "veto") return "You vetoed it";
    // They come with the answer to the new question
    if (reply.outcome === "randomize") return null;
    if (reply.die && reply.die <= 3) return `Fortuna rolled ${reply.die}`;
    return rules.noCards !== false && isLate(ask, reply, clock, reply.at)
        ? "The answer was late"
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
    return due.map(({ key, label, cards, die }) => (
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
                onClick={() => {
                    if (die) {
                        // The sheet asks whether to roll
                        postponed.set(postponed.get().filter((x) => x !== key));
                    } else if (dealt) {
                        drawForQuestion(key, label, cards);
                    } else {
                        confirmDrawn(key);
                    }
                }}
            >
                {die ? "Roll or draw" : dealt ? "Draw" : "Drawn"}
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
            // Its banner says so
            if (reply.outcome === "veto") continue;
            if (ownReplies.has(reply.key)) continue;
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

/** Twice the cards for 4 to 6, else none; a real die is fine too. */
export const Fortuna = ({ askKey }: { askKey: number }) => {
    const [real, setReal] = useState(false);
    const rolled = (die: number) => {
        rollFortuna(askKey, die);
        noticeToast(Dices, `You rolled ${die}`, {
            detail: die > 3 ? "twice the cards" : "no cards",
            toastId: `fortuna-${askKey}`,
        });
    };
    return (
        <div className="flex flex-col gap-2">
            <p className="text-[15px]">
                Fortuna: roll before you draw? 4 to 6 gives twice the cards, 1
                to 3 none.
            </p>
            <Pair>
                <button
                    type="button"
                    className={primaryClass}
                    onClick={() => rolled(1 + Math.floor(Math.random() * 6))}
                >
                    <Dices aria-hidden className="size-4" />
                    Roll
                </button>
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => rollFortuna(askKey, 0)}
                >
                    No roll
                </button>
                {!real && (
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => setReal(true)}
                    >
                        Real die
                    </button>
                )}
            </Pair>
            {real && <DieInput label="Your die showed" onPick={rolled} />}
        </div>
    );
};

function DrawSheet() {
    const due = useCardsDue();
    const later = useStore(postponed);
    const limit = useStore(realHandLimit);
    const sending = useStore(sendings);
    // Not before the bar on the card is done
    const next = due.find(
        (d) => !later.includes(d.key) && !(`reply-${d.key}` in sending),
    );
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
                <h2 className="min-w-0 flex-1 font-show text-xl leading-tight">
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
            {limit !== HAND_LIMIT && (
                <p className="text-[13px] text-muted-foreground">
                    You can hold {limit} cards.
                </p>
            )}
            {next.die && <Fortuna askKey={next.key} />}
            <button
                type="button"
                className={next.die ? actionClass : primaryClass}
                onClick={() => confirmDrawn(next.key)}
            >
                {next.cards.draw * next.cards.times === 1
                    ? "I drew it"
                    : "I drew them"}
            </button>
            <button type="button" className={actionClass} onClick={putOff}>
                Later
            </button>
        </Sheet>
    );
}

/** Reminds hiders to draw their cards after an answer. */
export const CardReminder = DrawSheet;
