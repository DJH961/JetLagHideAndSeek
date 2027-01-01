/**
 * The hider deck in the app, for when the real cards are not at hand.
 *
 * All of it stays on this phone: a room record would reach the seekers' phones
 * too, and the hand is a secret. So with several hiders one phone has the cards.
 *
 * A card is `<kind>#<n>`. It is in one place at a time: the pile, the offer,
 * the hand or the discards. Discards never come back before the next round.
 */
import { persistentAtom } from "@nanostores/persistent";
import { computed } from "nanostores";

import type { GameSize } from "@/lib/edition";
import { hider } from "@/lib/hider";
import { players } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";

import { type CurseCard, curseCard, taskText } from "./curses";
import { HAND_LIMIT, pocketwatches } from "./hand";
import {
    asks,
    confirmDrawn,
    curseNext,
    curses,
    gameClock,
    gameNow,
    houseRules,
    records,
    second,
    sizeNow,
    writeRecords,
} from "./ledger";
import { curseChoice } from "./localCurses";
import { endOf } from "./model";
import { MINUTE } from "./rules";

export type DeckSet = CurseCard["set"];
type BySize = [small: number, medium: number, large: number];

export interface CardKind {
    id: string;
    set: DeckSet;
    copies: number;
    type: "bonus" | "power" | "curse" | "trap" | "nothing";
    name: string;
    text: string;
    minutes?: BySize;
    percent?: number;
    /** Cards to give, cards to get, and by how much the hand grows. */
    swap?: { discard: number; draw: number; grow: number };
}

const SIZES: GameSize[] = ["small", "medium", "large"];
const HELD = "Counts if it is in your hand when you are found.";

const bonus = (
    colour: string,
    copies: number,
    minutes: BySize,
    set: DeckSet = "base",
): CardKind => ({
    id: `time-${colour}`,
    set,
    copies,
    type: "bonus",
    name: "Time bonus",
    text: HELD,
    minutes,
});

const percent = (value: number): CardKind => ({
    id: `time-percent-${value}`,
    set: "expansion",
    copies: 4,
    type: "bonus",
    name: "Time bonus",
    text: `That share of your hiding time, without other bonuses. ${HELD}`,
    percent: value,
});

const power = (
    id: string,
    copies: number,
    name: string,
    text: string,
    set: DeckSet = "base",
    swap?: CardKind["swap"],
): CardKind => ({ id, set, copies, type: "power", name, text, swap });

const swap = (discard: number, copies: number, set?: DeckSet) =>
    power(
        `discard-${discard}`,
        copies,
        `Discard ${discard}, draw ${discard + 1}`,
        `Discard ${discard} other ${discard === 1 ? "card" : "cards"}, then draw and keep ${discard + 1}.`,
        set,
        { discard, draw: discard + 1, grow: 0 },
    );

const grow = (by: number, set?: DeckSet) =>
    power(
        `expand-${by}`,
        2,
        `Draw ${by}, expand ${by}`,
        `Draw and keep ${by}. Your hand holds ${by} more for the rest of the round.`,
        set,
        { discard: 0, draw: by, grow: by },
    );

/** Numbers of the printed sets: 100 cards, and 80 in the expansion. */
export const KINDS: CardKind[] = [
    bonus("red", 25, [2, 3, 5]),
    bonus("orange", 15, [4, 6, 10]),
    bonus("yellow", 10, [6, 9, 15]),
    bonus("green", 3, [8, 12, 20]),
    bonus("blue", 2, [12, 18, 30]),
    power(
        "veto",
        4,
        "Veto",
        "Play it instead of an answer: no answer, no cards.",
    ),
    power(
        "randomize",
        4,
        "Randomize",
        "Play it instead of an answer: a random question of the same kind replaces it.",
    ),
    power(
        "duplicate",
        2,
        "Duplicate",
        "Play it as a copy of another card in your hand. Still in your hand at the end, it copies your best time bonus.",
    ),
    power(
        "move",
        1,
        "Move",
        "Discard your hand and tell the seekers your old station. They wait and the clock stands still while you find a new zone. Not in the endgame.",
    ),
    swap(1, 4),
    swap(2, 4),
    grow(1),
    bonus("black", 4, [20, 36, 60], "expansion"),
    percent(5),
    percent(10),
    swap(3, 4, "expansion"),
    grow(2, "expansion"),
    power(
        "discard-me",
        2,
        "Discard me",
        "Pays the whole cost of a curse, if that cost is to discard cards.",
        "expansion",
    ),
    {
        id: "time-trap",
        set: "expansion",
        copies: 5,
        type: "trap",
        name: "Time trap",
        text: "Lay it on a station and tell the seekers which. It grows, and is yours once they pass through.",
    },
    {
        id: "nothing",
        set: "expansion",
        copies: 5,
        type: "nothing",
        name: "Nothing",
        text: "Cannot be played, nor pay for a curse.",
    },
];

/** Curses which do something to the deck or the hand once they are played. */
export const DECK_CURSES = {
    "empty-mind": { button: "Choose 3 cards", cards: 3 },
    prophet: { button: "Sort the top cards", cards: 10 },
    "5-minute-king": { button: "Take them out", cards: 0 },
    sniper: { button: "They failed: draw 5", cards: 5 },
    sandman: { button: "Leave only time bonuses", cards: 0 },
    "rail-tycoon": { button: "Draw for the stops", cards: 0 },
} as const;
export type DeckCurse = keyof typeof DECK_CURSES;
/** They give their cards only when they are over. */
const AT_THE_END: DeckCurse[] = ["sniper", "rail-tycoon"];

const curseKind = (card: CurseCard): CardKind => ({
    id: `curse-${card.id}`,
    set: card.set,
    copies: 1,
    type: "curse",
    name: card.name,
    text: card.task,
});

const FIXED = new Map(KINDS.map((k) => [k.id, k]));

export const kindId = (card: string) => card.split("#")[0];

export const kindOf = (card: string): CardKind => {
    const id = kindId(card);
    const curse = curseCard(id.replace(/^curse-/, ""));
    return (
        FIXED.get(id) ??
        (curse
            ? curseKind(curse)
            : id.startsWith("curse-")
              ? // Not loaded yet, or of another version of the app
                {
                    ...FIXED.get("nothing")!,
                    id,
                    type: "curse",
                    name: "Curse",
                    text: "What it says is not loaded yet. Go online for a moment.",
                }
              : { ...FIXED.get("nothing")!, id, name: "Unknown card" })
    );
};

const copiesOf = (kinds: CardKind[], type: CardKind["type"]) =>
    kinds.reduce((sum, k) => sum + (k.type === type ? k.copies : 0), 0);

/**
 * More of each time bonus and powerup, in the proportions of the printed deck,
 * until there are two time bonuses and one powerup for each curse. No card
 * goes, so all curses stay in, and none gets fewer copies than printed.
 */
const balance = (kinds: CardKind[]): CardKind[] => {
    const curses = copiesOf(kinds, "curse");
    const extra = new Map<string, number>();
    for (const [type, wanted] of [
        ["bonus", 2 * curses],
        ["power", curses],
    ] as const) {
        const printed = copiesOf(kinds, type);
        const missing = wanted - printed;
        if (missing <= 0 || !printed) continue;
        const shares = kinds
            .filter((k) => k.type === type)
            .map((k) => ({ id: k.id, share: (k.copies * missing) / printed }));
        shares.forEach((x) => extra.set(x.id, Math.floor(x.share)));
        const given = shares.reduce((sum, x) => sum + Math.floor(x.share), 0);
        // What is left over goes to those cut off most
        [...shares]
            .sort((a, b) => (b.share % 1) - (a.share % 1))
            .slice(0, missing - given)
            .forEach((x) => extra.set(x.id, extra.get(x.id)! + 1));
    }
    return kinds.map((k) => ({
        ...k,
        copies: k.copies + (extra.get(k.id) ?? 0),
    }));
};

/** All cards of these sets; `curses` are those which fit the place. */
export const cardsOf = (
    sets: DeckSet[],
    curses: CurseCard[],
    balanced = false,
) => {
    const kinds = [...KINDS, ...curses.map(curseKind)].filter((kind) =>
        sets.includes(kind.set),
    );
    return (balanced ? balance(kinds) : kinds).flatMap(({ id, copies }) =>
        Array.from({ length: copies }, (_, i) => `${id}#${i + 1}`),
    );
};

/** Below `n`, all equally likely. */
const randomBelow = (n: number): number => {
    const limit = Math.floor(2 ** 32 / n) * n;
    const [value] = crypto.getRandomValues(new Uint32Array(1));
    return value < limit ? value % n : randomBelow(n);
};

export const shuffled = (cards: string[], random = randomBelow) => {
    const list = [...cards];
    for (let i = list.length - 1; i > 0; i--) {
        const j = random(i + 1);
        [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
};

/* One round, without side effects */

interface Offer {
    cards: string[];
    keep: number;
    label: string;
    /** The question it is for; absent for a powerup. */
    key?: number;
    /** See `drawId`. */
    id?: string;
    /** Pocketwatch: all time bonuses kept of it count as one card. */
    asOne?: true;
}

export interface Round {
    /** `hidingFrom` of the round it was dealt for; 0 before there was one. */
    round: number;
    /** What it was dealt from, see `recipe`. */
    from?: string;
    /** Next card first. */
    pile: string[];
    hand: string[];
    gone: string[];
    /** By how much powerups made the hand larger. */
    extra: number;
    /** Drawn and not chosen from yet; kept, so that a reload changes nothing. */
    offer: Offer | null;
    /** How often was drawn for each question. */
    draws: Record<string, number>;
    /** Discarded last, for a slip; gone with the next draw. */
    slip?: string[];
    /** Cards which became something in the game, with what was paid. */
    played: Played[];
    /** No limit any more, by a Sniper. */
    boundless?: boolean;
}

/** A card and its price; `by` is the record it became. */
export interface Played {
    by: string;
    /** Kind of the card, as a Duplicate can be played as another one. */
    kind: string;
    cards: string[];
    /** What it does to the deck was done. */
    done?: boolean;
}

export const deal = (cards: string[], round: number): Round => ({
    round,
    pile: shuffled(cards),
    hand: [],
    gone: [],
    extra: 0,
    offer: null,
    draws: {},
    played: [],
});

/** The one the hiders start with by house rule. */
const FIRST_VETO = "veto#1";

export const isUntouched = (r: Round) =>
    !r.offer &&
    r.gone.length === 0 &&
    (r.hand.length === 0 ||
        (r.hand.join() === FIRST_VETO &&
            Object.keys(r.draws).length + r.played.length === 0));

/** Fewer than asked for when the pile runs out: discards stay out. */
export const drawFrom = (
    r: Round,
    draw: number,
    { keep, ...what }: Omit<Offer, "cards">,
): Round => {
    if (r.offer) return r;
    const cards = r.pile.slice(0, draw);
    return {
        ...r,
        slip: undefined,
        pile: r.pile.slice(draw),
        offer: { ...what, cards, keep: Math.min(keep, cards.length) },
    };
};

/** Whether so many may be kept, no more and no fewer. */
export const canKeep = (
    { cards, keep, asOne }: Pick<Offer, "cards" | "keep" | "asOne">,
    chosen: string[],
) => {
    if (!asOne) return chosen.length === keep;
    const others = chosen.filter((c) => kindOf(c).type !== "bonus").length;
    const count = others + (chosen.length > others ? 1 : 0);
    return count === keep || (count < keep && chosen.length === cards.length);
};

export const keepFrom = (r: Round, kept: string[]): Round => {
    const { offer } = r;
    const chosen = offer?.cards.filter((c) => kept.includes(c)) ?? [];
    if (!offer || !canKeep(offer, chosen)) return r;
    return {
        ...r,
        offer: null,
        hand: [...r.hand, ...chosen],
        gone: [...r.gone, ...offer.cards.filter((c) => !chosen.includes(c))],
        draws:
            offer.id === undefined
                ? r.draws
                : { ...r.draws, [offer.id]: (r.draws[offer.id] ?? 0) + 1 },
    };
};

export const discardFrom = (r: Round, cards: string[]): Round => {
    const slip = r.hand.filter((c) => cards.includes(c));
    return {
        ...r,
        slip,
        hand: r.hand.filter((c) => !cards.includes(c)),
        gone: [...r.gone, ...slip],
    };
};

export const playFrom = (
    r: Round,
    by: string,
    kind: string,
    cards: string[],
): Round => ({
    ...discardFrom(r, cards),
    slip: undefined,
    played: [...r.played, { by, kind, cards }],
});

/** From the discards back into the hand. */
const returned = (r: Round, cards: string[]): Round => ({
    ...r,
    hand: [...r.hand, ...cards.filter((c) => r.gone.includes(c))],
    gone: r.gone.filter((c) => !cards.includes(c)),
});

/** Empty Mind: any cards of the deck, which is then no longer drawn from. */
export const takeFrom = (r: Round, cards: string[]): Round => ({
    ...r,
    pile: r.pile.filter((c) => !cards.includes(c)),
    hand: [...r.hand, ...r.pile.filter((c) => cards.includes(c))],
});

/** Prophet: the top cards in a new order, first one on top. */
export const sortTop = (r: Round, top: string[]): Round => {
    const old = r.pile.slice(0, top.length);
    return [...old].sort().join() === [...top].sort().join()
        ? { ...r, pile: [...top, ...r.pile.slice(top.length)] }
        : r;
};

/**
 * 5-Minute King. "5 minutes" is the red card at the values of a large game, so
 * at every size the red ones are meant.
 */
export const FIVE = "time-red";
export const withoutFives = (r: Round): Round => ({
    ...r,
    pile: shuffled(r.pile.filter((c) => kindId(c) !== FIVE)),
    gone: [...r.gone, ...r.pile.filter((c) => kindId(c) === FIVE)],
});

/** Sandman: from now on only time bonuses are drawn. */
export const onlyBonuses = (r: Round): Round => ({
    ...r,
    pile: r.pile.filter((c) => kindOf(c).type === "bonus"),
    gone: [...r.gone, ...r.pile.filter((c) => kindOf(c).type !== "bonus")],
});

/* What curses cost */

export interface Price {
    count: number | "hand";
    of?: "bonus" | "power" | "curse" | "veto" | "randomize";
    /** Together at least so many minutes. */
    minutes?: BySize;
    /** Only the red ones, see `FIVE`. */
    fives?: boolean;
    /** The app picks it. */
    random?: boolean;
    /** Of "hand": time bonuses stay. */
    keepsBonuses?: boolean;
}

const BONUS_MINUTES: Record<string, BySize> = {
    "data-leak": [4, 6, 10],
    runner: [4, 6, 10],
    "express-route": [10, 15, 20],
    "prosperous-home": [10, 15, 20],
    rochambeau: [30, 30, 30],
};
const NUMBERS: Record<string, number> = { a: 1, two: 2, three: 3 };

/** The cards to discard for a curse; null when it costs something else. */
export const priceOf = (card: CurseCard): Price | null => {
    if (!/^discard/i.test(card.cost)) return null;
    const minutes = BONUS_MINUTES[card.id];
    if (minutes) return { count: 0, of: "bonus", minutes };
    if (/hand/i.test(card.cost)) return { count: "hand" };
    if (/all but time bonuses/i.test(card.cost)) {
        return { count: "hand", keepsBonuses: true };
    }
    const [, amount, what] = /^discard (\S+) (.*)$/i.exec(card.cost) ?? [];
    if (!what) return null;
    return {
        count: NUMBERS[amount] ?? Number(amount),
        ...(/^random card/i.test(what) && { random: true }),
        ...(/bonus/i.test(what)
            ? { of: "bonus", ...(/5.minute/i.test(what) && { fives: true }) }
            : /power-?up/i.test(what)
              ? { of: "power" }
              : /curse/i.test(what)
                ? { of: "curse" }
                : /veto/i.test(what)
                  ? { of: "veto" }
                  : /randomize/i.test(what) && { of: "randomize" }),
    };
};

export const minutesOf = (card: string, size: GameSize) =>
    kindOf(card).minutes?.[SIZES.indexOf(size)] ?? 0;

/** Whether this card can be part of the price. */
export const canPay = (card: string, price: Price, size: GameSize) => {
    const kind = kindOf(card);
    if (kind.id === "discard-me") return true;
    // All of the hand goes by itself; there is nothing to choose
    if (kind.type === "nothing" || price.count === "hand") return false;
    if (price.of === "veto" || price.of === "randomize") {
        return kind.id === price.of;
    }
    return (
        (!price.of || kind.type === price.of) &&
        (!price.minutes || minutesOf(card, size) > 0) &&
        (!price.fives || kind.id === FIVE)
    );
};

/** What goes when a price of "hand" is paid. */
export const wholePrice = (price: Price, others: string[]) =>
    price.keepsBonuses
        ? others.filter((c) => kindOf(c).type !== "bonus")
        : others;

/** `others`: the hand without the curse itself. */
export const isPaid = (
    price: Price | null,
    chosen: string[],
    others: string[],
    size: GameSize,
) => {
    if (!price) return chosen.length === 0;
    if (
        chosen.length === 1 &&
        others.includes(chosen[0]) &&
        kindId(chosen[0]) === "discard-me"
    ) {
        return true;
    }
    if (price.count === "hand") {
        return chosen.length === wholePrice(price, others).length;
    }
    if (!chosen.every((c) => others.includes(c) && canPay(c, price, size))) {
        return false;
    }
    return price.minutes
        ? chosen.reduce((sum, c) => sum + minutesOf(c, size), 0) >=
              price.minutes[SIZES.indexOf(size)]
        : chosen.length === price.count;
};

/** What the hand is worth at the end; each Duplicate copies the best card. */
export const handWorth = (hand: string[], size: GameSize, hiddenMs: number) => {
    const worth = (c: string) =>
        minutesOf(c, size) +
        ((kindOf(c).percent ?? 0) / 100) * (hiddenMs / MINUTE);
    const own = hand.filter((c) => kindOf(c).type === "bonus");
    const best = [...own].sort((a, b) => worth(b) - worth(a))[0];
    const copies = hand.filter((c) => kindId(c) === "duplicate");
    const all = [...own, ...(best ? copies.map(() => best) : [])];
    return {
        minutes: all.reduce((sum, c) => sum + minutesOf(c, size), 0),
        percent: all.reduce((sum, c) => sum + (kindOf(c).percent ?? 0), 0),
    };
};

/* This phone */

/** A house rule, so both sides know of it. Null: played with real cards. */
export const deckSets = computed(
    houseRules,
    ({ appCards, xCurses }): DeckSet[] | null =>
        appCards
            ? [
                  "base",
                  ...(appCards.sets ?? []),
                  ...(xCurses ? (["expert"] as const) : []),
              ]
            : null,
);

const EMPTY: Round = {
    round: 0,
    pile: [],
    hand: [],
    gone: [],
    extra: 0,
    offer: null,
    draws: {},
    played: [],
};
const stored = persistentAtom<Round>("hiderDeck", EMPTY, {
    encode: JSON.stringify,
    decode: (text) => ({ ...EMPTY, ...JSON.parse(text) }),
});

/** The cards of the rules as they are now. */
export const deckCards = computed(
    [deckSets, houseRules, curseChoice],
    (sets, { appCards }, curses) =>
        cardsOf(sets ?? [], curses, appCards?.balanced),
);
/** Tells whether a deck was dealt from other cards than those of now. */
const recipe = computed([deckCards, houseRules], (cards, { xVeto }) => {
    let sum = 0;
    for (const c of cards.join()) sum = (sum * 31 + c.charCodeAt(0)) | 0;
    return `${cards.length} ${sum}${xVeto ? " veto" : ""}`;
});

const freshFor = (round: number): Round => {
    const dealt = { ...deal(deckCards.get(), round), from: recipe.get() };
    return houseRules.get().xVeto
        ? {
              ...dealt,
              pile: dealt.pile.filter((c) => c !== FIRST_VETO),
              hand: [FIRST_VETO],
          }
        : dealt;
};

/** Other rules count at once while nobody drew, else from the next round on. */
const isStale = (r: Round) => r.from !== recipe.get() && isUntouched(r);

/** Deals anew only once a new round is known, never as the clock is missing. */
const current = (): Round => {
    const r = stored.get();
    const now = gameClock.get()?.hidingFrom ?? r.round;
    return now === r.round && !isStale(r) ? r : freshFor(now);
};

const change = (step: (r: Round) => Round) => stored.set(step(current()));

/** What to show; a round not dealt yet has an empty hand, or the first veto. */
export const deckNow = computed(
    [stored, gameClock, deckSets, recipe, houseRules],
    (r, clock, sets, _, { xVeto }) =>
        !sets
            ? null
            : (clock && clock.hidingFrom !== r.round) || isStale(r)
              ? {
                    ...EMPTY,
                    round: clock?.hidingFrom ?? r.round,
                    hand: clock && xVeto ? [FIRST_VETO] : [],
                    pile: null,
                }
              : r,
);

/**
 * Record `q:dealer`: which phone deals in this round, so that several hiders
 * draw from one deck only. Says nothing about the cards. Seekers' phones hold
 * it as well and do not show it.
 */
interface Dealer {
    clientId: string;
    name: string;
}
const DEALER = "q:dealer";
const dealer = computed(
    records,
    (all) => (all[DEALER] as Dealer | undefined) ?? null,
);

/**
 * The other hider whose phone deals; null when that is nobody or me. Until one
 * says so it is the first of the hiders, the same one on every phone.
 */
export const dealtBy = computed(
    [dealer, room, hider, players, gameClock, deckSets],
    (named, session, { enabled }, others, clock, sets) => {
        if (!sets || !session || !enabled) return null;
        // Changed sides since then
        const hides = (p: Dealer | null) =>
            !!p &&
            others.find((o) => o.clientId === p.clientId)?.role !== "seeker";
        const who = hides(named) ? named : clock?.hiders?.find(hides);
        return who && who.clientId !== session.clientId ? who.name : null;
    },
);

export const usesDeck = computed(
    [deckSets, hider, dealtBy],
    (sets, { enabled }, other) => !!sets && enabled && other === null,
);

const claim = () => {
    const session = room.get();
    if (!session || !hider.get().enabled) return;
    const { clientId, name } = session;
    if (dealer.get()?.clientId === clientId) return;
    writeRecords({ [DEALER]: { clientId, name } satisfies Dealer });
};

/** This phone deals from now on, from a new deck. */
export const dealHere = () => {
    claim();
    stored.set(freshFor(gameClock.get()?.hidingFrom ?? 0));
};

/** Curses of this round which are still a record, by card. */
const cursesOn = (card: string) => curses.get().filter((c) => c.card === card);

export const handLimit = computed(
    [deckNow, curses, pocketwatches],
    (r, _, less) =>
        r?.boundless || cursesOn("open-mind").length
            ? Infinity
            : Math.max(0, HAND_LIMIT + (r?.extra ?? 0) - less),
);

/** After an Empty Mind nobody draws any more, also not by a powerup. */
export const mayDraw = computed(curses, () => !cursesOn("empty-mind").length);

/** One entry for one question, also if the app sees it again after an undo. */
export const drawId = (key: number) =>
    `${key}@${asks.get().find((a) => a.key === key)?.at ?? 0}`;

export const drawForQuestion = (
    key: number,
    label: string,
    cards: { draw: number; keep: number },
) =>
    change((r) =>
        drawFrom(r, cards.draw, {
            key,
            id: drawId(key),
            label,
            keep: cards.keep,
            ...(pocketwatches.get() > 0 && { asOne: true }),
        }),
    );

/** `times`: how often the question of the offer gives cards. */
export const keepCards = (kept: string[], times = 1) => {
    const { offer } = stored.get();
    change((r) => keepFrom(r, kept));
    const after = stored.get();
    if (
        offer?.key !== undefined &&
        !after.offer &&
        after.draws[offer.id!] >= times
    ) {
        confirmDrawn(offer.key);
    }
};

export const discard = (cards: string[]) =>
    change((r) => discardFrom(r, cards));

/** `by`: the record of the curse, reply or trap it became. */
export const spend = (by: string, kind: string, cards: string[]) =>
    change((r) => playFrom(r, by, kind, cards));

/** A powerup which draws: `card` is what leaves, a Duplicate perhaps. */
export const playSwap = (card: string, kind: CardKind, paid: string[]) => {
    const { discard, draw, grow } = kind.swap!;
    if (current().offer || paid.length !== discard || !mayDraw.get()) return;
    change((r) => {
        const less = discardFrom(r, [card, ...paid]);
        return drawFrom({ ...less, extra: r.extra + grow }, draw, {
            keep: draw,
            label: kind.name,
        });
    });
};

/** The one to use when a Veto or Randomize is played on a question. */
export const cardFor = (hand: string[], id: string) =>
    hand.find((c) => kindId(c) === id);

/* What was played and is not there: withdrawn, replaced or undone */

const isThere = ({ by, kind }: Played) => {
    const record = records.get()[by] as { outcome?: string } | undefined;
    // Taken back, and answered in another way since then
    if (by.startsWith("q:reply-")) return record?.outcome === kind;
    return !!record || by === `q:curse-${curseNext.get()?.curse.id}`;
};

export const lostPlay = computed(
    [deckNow, records, curseNext],
    (r) => r?.played.find((p) => !p.done && !isThere(p)) ?? null,
);

/** The card and its price come back into the hand. */
export const takeBackPlay = (by: string) =>
    change((r) => {
        const play = r.played.find((p) => p.by === by);
        if (!play || play.done || isThere(play)) return r;
        return {
            ...returned(r, play.cards),
            played: r.played.filter((p) => p !== play),
        };
    });

export const takeBack = () =>
    change((r) => ({ ...returned(r, r.slip ?? []), slip: undefined }));

/* Curses which change the deck */

/** The next one to be settled; a Sniper, say, only once its minute is over. */
export const deckTask = computed(
    [deckNow, records, second],
    (r): { by: string; card: DeckCurse } | null => {
        for (const { by, kind, done } of r?.played ?? []) {
            const card = kind.replace(/^curse-/, "") as DeckCurse;
            if (done || !(card in DECK_CURSES)) continue;
            const curse = curses.get().find((c) => `q:curse-${c.id}` === by);
            if (!curse) continue;
            const over =
                curse.liftedAt !== undefined ||
                gameNow() >= endOf(curse, gameClock.get()?.pauses);
            if (over || !AT_THE_END.includes(card)) return { by, card };
        }
        return null;
    },
);

const settle = (by: string, step: (r: Round) => Round) =>
    change((r) => {
        const play = r.played.find((p) => p.by === by);
        // Sniper draws, which has to wait for an open choice
        if (!play || play.done || r.offer) return r;
        return {
            ...step(r),
            played: r.played.map((p) =>
                p === play ? { ...p, done: true } : p,
            ),
        };
    });

/** `cards`: those chosen, or the new order. */
export const settleCurse = (
    { by, card }: { by: string; card: DeckCurse },
    cards: string[] = [],
) =>
    settle(by, (r) => {
        switch (card) {
            case "empty-mind":
                return takeFrom(r, cards);
            case "prophet":
                return sortTop(r, cards);
            case "5-minute-king":
                return withoutFives(r);
            case "sandman":
                return onlyBonuses(r);
            case "rail-tycoon": {
                const curse = curses
                    .get()
                    .find((c) => `q:curse-${c.id}` === by);
                const stops = Number(curse?.tools?.count ?? 0);
                return stops > 0 && mayDraw.get()
                    ? drawFrom(r, stops, { keep: stops, label: "Rail Tycoon" })
                    : r;
            }
            case "sniper":
                return mayDraw.get()
                    ? drawFrom({ ...r, boundless: true }, 5, {
                          keep: 5,
                          label: "Sniper",
                      })
                    : r;
        }
    });

/** What a card says, at the size of the game. */
export const textOf = (card: string) =>
    taskText(kindOf(card).text, sizeNow.get());

/* While the app runs */

/**
 * For each round in which this phone deals it says so, and an undone Veto or
 * Randomize is back in the hand at once.
 */
export const watchDealing = () => {
    const check = () => {
        if (gameClock.get() && usesDeck.get()) claim();
    };
    const restore = () => {
        const by = lostPlay.get()?.by;
        // If the seekers took the question back, the hiders decide
        const open = asks.get().some((a) => by === `q:reply-${a.key}`);
        if (by && open) takeBackPlay(by);
    };
    // Not to the room: that changes with the claim itself
    const stops = [
        gameClock.listen(check),
        usesDeck.listen(check),
        lostPlay.listen(restore),
    ];
    check();
    return () => stops.forEach((stop) => stop());
};
