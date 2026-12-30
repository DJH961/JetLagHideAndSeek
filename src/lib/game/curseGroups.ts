/** The curses in play, by where they come from. Each source works the same. */
import { computed } from "nanostores";

import { type CurseCard, CURSES } from "./curses";
import { KINDS } from "./hiderDeck";
import { houseRules } from "./ledger";
import { localCards, regionalPacks } from "./localCurses";
import type { HouseRules } from "./model";

export type CurseSource = CurseCard["set"];

export interface CurseGroup {
    id: CurseSource;
    title: string;
    /** As part of a sentence: "24 of the base game". */
    short: string;
    /** What it is and where the cards come from. */
    hint: string;
    cards: CurseCard[];
    /** The ids of those in play. */
    on: string[];
    /** How many are in play in a standard game. */
    usual: number;
}

export const CURSE_TITLES = {
    base: "Base game",
    expansion: "Expansion pack",
    expert: "Expert expansion",
    area: "Regional curses",
} as const;

/** Cards of the expansion besides its curses, as many as are dealt. */
const OTHERS = KINDS.filter((k) => k.set === "expansion").reduce(
    (sum, k) => sum + k.copies,
    0,
);

/** Whether the source is used at all; with real cards most of them are. */
const isUsed = (id: CurseSource, { appCards, xCurses }: HouseRules) => {
    if (id === "base") return true;
    if (id === "expert") return !!xCurses;
    return !appCards || !!appCards.sets?.includes(id);
};

/** `local` are the cards of the place played in, `place` is its name. */
export const curseGroupsOf = (
    rules: HouseRules,
    local: CurseCard[] = [],
    place = "",
): CurseGroup[] => {
    const app = !!rules.appCards;
    const group = (
        id: CurseSource,
        title: string,
        short: string,
        hint: string,
    ): CurseGroup => {
        const cards =
            id === "area" ? local : CURSES.filter((c) => c.set === id);
        const on = isUsed(id, rules)
            ? cards.filter((c) => !rules.cardsOff?.includes(c.id))
            : [];
        const all = id === "base" || (id !== "expert" && !app);
        return {
            id,
            title,
            short,
            hint,
            cards,
            on: on.map((c) => c.id),
            usual: all ? cards.length : 0,
        };
    };
    return [
        group(
            "base",
            CURSE_TITLES.base,
            "of the base game",
            "The curses in the box of the game",
        ),
        group(
            "expansion",
            CURSE_TITLES.expansion,
            "of the expansion pack",
            app
                ? `From the box you can buy in addition. Its ${OTHERS} other cards, such as time bonuses, join the deck too`
                : "From the box you can buy in addition",
        ),
        group(
            "expert",
            CURSE_TITLES.expert,
            "of the expert expansion",
            "Curses of the expansion for expert mode, such as Bermuda Triangle and Pocketwatch. You do not need the box, the app has them",
        ),
        ...(local.length
            ? [
                  group(
                      "area",
                      CURSE_TITLES.area,
                      "regional",
                      `Made for ${place}. Not in any box, the app has them`,
                  ),
              ]
            : []),
    ];
};

/** The sources of this game, with what is in play. */
export const curseGroups = computed(
    [houseRules, localCards, regionalPacks],
    (rules, local, packs) =>
        curseGroupsOf(
            rules,
            local,
            packs
                .filter((x) => local.some((c) => c.pack === x.id))
                .map((x) => x.name)
                .join(" and "),
        ),
);

/** The rules which put exactly these cards of a source in play. */
export const chooseCurses = (
    rules: HouseRules,
    { id, cards }: Pick<CurseGroup, "id" | "cards">,
    on: string[],
): Partial<HouseRules> => {
    const { appCards } = rules;
    const ids = cards.map((c) => c.id);
    const others = (rules.cardsOff ?? []).filter((x) => !ids.includes(x));
    // A source which can be left out as a whole needs no list of its cards
    const whole = id === "expert" || (id !== "base" && !!appCards);
    const off =
        whole && !on.length
            ? others
            : [...others, ...ids.filter((x) => !on.includes(x))];
    const change: Partial<HouseRules> = {
        cardsOff: off.length ? off : undefined,
    };
    if (id === "expert") change.xCurses = on.length > 0 || undefined;
    if ((id === "expansion" || id === "area") && appCards) {
        const sets = (appCards.sets ?? []).filter((x) => x !== id);
        change.appCards = {
            ...appCards,
            sets: on.length ? [...sets, id] : sets,
        };
    }
    return change;
};

/** "24 of the base game, 12 of the expert expansion". */
export const cursesText = (groups: CurseGroup[]) =>
    groups
        .filter((g) => g.on.length)
        .map((g) => `${g.on.length} ${g.short}`)
        .join(", ") || "None";

/** What differs from a standard game: "12 curses of the expert expansion". */
export const ownCursesText = (groups: CurseGroup[]) =>
    groups
        .filter((g) => g.on.length !== g.usual)
        .map(({ on, cards, short }) => {
            const count = !on.length
                ? "no"
                : on.length < cards.length
                  ? `${on.length} of ${cards.length}`
                  : `${on.length}`;
            return short === "regional"
                ? `${count} regional curses`
                : `${count} curses ${short}`;
        })
        .join(", ") || undefined;
