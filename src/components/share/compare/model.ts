/** Which differences get a card, in which order, and what the top line says. */
import {
    checkedFor,
    type DifferentPair,
    type Effect,
    type QuestionComparison,
    type ZoneCheck,
} from "@/lib/share/compare";
import type { Decision } from "@/lib/share/compareSession";
import type { Question } from "@/maps/schema";

export type CardKind = "flip" | "answer" | "theirs" | "mine" | "pin" | "minor";

/** Most important first. */
export const RANK: Record<CardKind, number> = {
    flip: 0,
    answer: 1,
    theirs: 2,
    mine: 3,
    pin: 4,
    minor: 5,
};

export interface Card {
    /** As the keys of `decisions`. */
    id: string;
    kind: CardKind;
    rank: number;
    /** Changes with either version, which reopens a kept card. */
    sig: string;
    mine: Question | null;
    theirs: Question | null;
    pair?: DifferentPair;
    check?: ZoneCheck;
    effect?: Effect | "error";
    /** Still being worked out, so it may turn out to matter. */
    pending: boolean;
}

export interface Known {
    checks: Record<number, { for: string; check: ZoneCheck }>;
    effects: Record<number, Effect | "error">;
    effectsFor: Record<number, string>;
    /** The areas could not be worked out, so no effects will come. */
    failed: boolean;
}

function pairCard(pair: DifferentPair, known: Known): Card {
    const key = pair.mine.key;
    const sig = checkedFor(pair);
    const entry = known.checks[key];
    const check = entry?.for === sig ? entry.check : undefined;
    const effect =
        known.effectsFor[key] === sig ? known.effects[key] : undefined;
    const waiting = !check || (!effect && !known.failed);

    let kind: CardKind = "pin";
    let pending = false;
    if (check?.status === "flip") kind = "flip";
    else if (pair.differs.some((d) => d !== "location")) kind = "answer";
    else if (waiting) pending = true;
    else if (
        check.status === "same" &&
        !check.warning &&
        effect &&
        effect !== "error" &&
        effect.size !== "real"
    ) {
        kind = "minor";
    }
    return {
        id: `m${key}`,
        kind,
        rank: RANK[kind],
        sig,
        mine: pair.mine,
        theirs: pair.theirs,
        pair,
        check,
        effect,
        pending,
    };
}

const missingCard = (question: Question, kind: "mine" | "theirs"): Card => ({
    id: `${kind === "mine" ? "m" : "t"}${question.key}`,
    kind,
    rank: RANK[kind],
    sig: kind,
    mine: kind === "mine" ? question : null,
    theirs: kind === "theirs" ? question : null,
    pending: false,
});

const changed = ({ effect }: Card) =>
    effect && effect !== "error" ? effect.lost + effect.gained : 0;

export const buildCards = (list: QuestionComparison, known: Known): Card[] =>
    [
        ...list.different.map((pair) => pairCard(pair, known)),
        ...list.onlyTheirs.map((q) => missingCard(q, "theirs")),
        ...list.onlyMine.map((q) => missingCard(q, "mine")),
    ].sort((a, b) => a.rank - b.rank || changed(b) - changed(a));

export const isDecided = (
    card: Card,
    decisions: Record<string, Decision>,
): boolean => {
    const decision = decisions[card.id];
    return decision?.kind === "kept" && decision.sig === card.sig;
};

export interface Verdict {
    tone: "wait" | "ok" | "act";
    text: string;
}

export function verdict({
    cards,
    decisions,
    loading,
    gameAreaDiffers,
}: {
    cards: Card[];
    decisions: Record<string, Decision>;
    loading: boolean;
    gameAreaDiffers: boolean;
}): Verdict {
    const open = cards.filter((card) => !isDecided(card, decisions));
    const act = open.filter((c) => c.kind !== "minor" && !c.pending).length;
    if (act) {
        const things = act === 1 ? "thing" : "things";
        return { tone: "act", text: `${act} ${things} to sort out.` };
    }
    if (loading || open.some((c) => c.pending)) {
        return { tone: "wait", text: "Checking the differences…" };
    }
    if (open.length) {
        return { tone: "ok", text: "Small differences, nothing important." };
    }
    if (gameAreaDiffers) {
        return { tone: "act", text: "Your game areas differ." };
    }
    return {
        tone: "ok",
        text: Object.keys(decisions).length
            ? "All sorted."
            : "Your maps match.",
    };
}
