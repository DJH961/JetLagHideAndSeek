/** One everyday sentence per difference, and the numbers behind it. */
import { findCategory } from "@/components/cards/categories";
import { formatDistance } from "@/lib/edition";
import type { DifferentPair, Effect } from "@/lib/share/compare";
import { answerText, questionTitle } from "@/lib/share/send";
import type { Units } from "@/maps/schema";

import type { Card } from "./model";

export const apart = (metres: number, unit: Units) =>
    formatDistance(
        unit === "miles"
            ? { value: metres / 1609.344, unit: "miles" }
            : { value: metres, unit: "meters" },
    );

/** "the nearest museum", "the zone": what a flip changes. */
function subject(pair: DifferentPair) {
    const question = pair.mine;
    if (question.id !== "matching") return "the answer";
    const type: string = question.data.type;
    if (type.endsWith("zone")) return "the zone";
    if (type.startsWith("same-")) return "the nearest station";
    const name = findCategory("matching", type)?.name;
    return name ? `the nearest ${name.toLowerCase()}` : "the nearest place";
}

export const theirAnswer = (mine: string, theirs: string) => {
    if (mine === "Not answered") {
        return `You have no answer yet, they say ${theirs}.`;
    }
    if (theirs === "Not answered") {
        return `You say ${mine}, they have no answer yet.`;
    }
    return `You say ${mine}, they say ${theirs}.`;
};

export function sentence(card: Card, unit: Units): string {
    if (card.kind === "theirs") return "They asked this, you don't have it.";
    if (card.kind === "mine") return "You asked this, they don't have it.";

    const pair = card.pair!;
    const pins =
        pair.distance === undefined
            ? null
            : `Your pins are ${apart(pair.distance, unit)} apart`;

    if (card.kind === "flip") {
        const change = pair.mine.id === "tentacles";
        if (!pins) return "Your settings change what this is about.";
        return change
            ? `${pins}, but different places are in reach.`
            : `${pins}, but ${subject(pair)} changes.`;
    }
    if (card.kind === "answer") {
        return pair.differs.includes("answer") && !pair.differs.includes("type")
            ? theirAnswer(answerText(pair.mine), answerText(pair.theirs))
            : `You asked ${questionTitle(pair.mine)}, they asked ${questionTitle(pair.theirs)}.`;
    }
    if (card.pending) return "Checking what this changes…";
    if (card.kind === "minor") return `${pins}. Nothing important changes.`;
    if (card.check?.status === "unchecked") {
        return "Could not check if this changes the zone.";
    }
    if (card.check?.status === "same" && card.check.warning) {
        return card.check.warning;
    }
    if (card.effect === "error" || !card.effect) {
        return "Could not work out what this changes.";
    }
    return `${pins}, and that changes what is left.`;
}

export const isUnanswered = ({ mine, theirs }: DifferentPair) =>
    mine.data.answered === false && theirs.data.answered === false;

const percent = (share: number) => `${(share * 100).toFixed(1)}%`;

const km2 = (area: number) =>
    area < 50_000 ? "under 0.1 km²" : `${(area / 1e6).toFixed(1)} km²`;

const effectLines = (effect: Effect) =>
    effect.size === "none"
        ? ["Today it changes nothing in your remaining area."]
        : [
              `Game area left: ${percent(effect.before)} with yours, ${percent(effect.after)} with theirs.`,
              `${km2(effect.lost)} removed, ${km2(effect.gained)} added.`,
          ];

/** The numbers, shown only on request. */
export function details(card: Card, unit: Units): string[] {
    const { pair, check, effect } = card;
    if (!pair) return [];
    const lines: string[] = [];
    if (pair.ends) {
        lines.push(
            `Start pins ${apart(pair.ends.start, unit)} apart, end pins ${apart(pair.ends.end, unit)}.`,
        );
    } else if (pair.distance !== undefined) {
        lines.push(`Pins ${apart(pair.distance, unit)} apart.`);
    }
    if (check?.status === "flip") lines.push(check.change);
    if (check?.status === "same" && check.note) lines.push(check.note);
    if (effect && effect !== "error") lines.push(...effectLines(effect));
    return lines;
}
