import { type Kind, KIND_COLORS } from "@/lib/kinds";
import type { ICON_COLORS } from "@/maps/api/constants";
import type { Question, Questions } from "@/maps/schema";

/** Saved with each question; only older apps show it. */
export type PinColor = keyof typeof ICON_COLORS;
export type Pattern =
    | "solid"
    | "diagonal"
    | "dots"
    | "horizontal"
    | "vertical"
    | "grid"
    | "zigzag"
    | "checks";

interface PinStyle {
    fill: string;
    /** Text on `fill`. */
    ink: string;
    pattern: Pattern;
    /** What friends without colourblind mode call it. */
    name: string;
}

/** With colourblind mode each kind also has a pattern of its own. */
const PATTERNS: Record<Kind, [Pattern, name: string]> = {
    matching: ["diagonal", "dark blue"],
    measuring: ["horizontal", "green"],
    radius: ["dots", "orange"],
    thermometer: ["vertical", "yellow"],
    tentacles: ["checks", "purple"],
    photo: ["grid", "light blue"],
    weather: ["zigzag", "teal"],
};

/** The one source for the colour of a question's card and its pins. */
export const kindStyle = (kind: Kind, colorblind: boolean): PinStyle => {
    const [pattern, name] = PATTERNS[kind];
    return {
        ...KIND_COLORS[kind],
        pattern: colorblind ? pattern : "solid",
        name,
    };
};

type NumberOf = (questions: Questions, key: number) => number;

let numberOf: NumberOf = (questions, key) =>
    questions.findIndex((x) => x.key === key) + 1;

/** `numbering.ts` needs the ledger, which needs this file, so it hands it in. */
export const numberWith = (next: NumberOf) => {
    numberOf = next;
};

/** Shown on the card and inside its pins; see `numbering.ts`. */
export const questionNumber: NumberOf = (questions, key) =>
    numberOf(questions, key);

export const QUESTION_LABELS: Record<Question["id"], string> = {
    radius: "Radar",
    thermometer: "Thermometer",
    tentacles: "Tentacles",
    matching: "Matching",
    measuring: "Measuring",
    weather: "Weather",
};

/** A single question of the kind, as on its card. */
export const QUESTION_NAMES: typeof QUESTION_LABELS = {
    ...QUESTION_LABELS,
    tentacles: "Tentacle",
};

/** What drew an entry nobody asked, which has no number; null for a question. */
export const curseTitle = (question: Question): string | null => {
    const { curse, curseName } = question.data as {
        curse?: string;
        curseName?: string;
    };
    if (!curse) return null;
    if (!curseName) return "Curse of the Long Shot";
    return /curse/i.test(curseName) ? curseName : `Curse of the ${curseName}`;
};

const usedColors = (question: Question): PinColor[] =>
    question.id === "thermometer"
        ? [question.data.colorA, question.data.colorB]
        : [question.data.color];

/** The colour of its card, for a mark elsewhere. */
export const colorOf = (question: Question | undefined, colorblind: boolean) =>
    question && kindStyle(question.id, colorblind).fill;

/**
 * The least used colours. This app shows the colour of the kind instead, but
 * an older one in the same room still paints a question in its own.
 */
export const nextColors = (questions: Questions, count: number): PinColor[] => {
    const uses = questions.flatMap(usedColors);
    const amount = (color: PinColor) =>
        uses.filter((used) => used === color).length;
    const order: PinColor[] = [
        "red",
        "blue",
        "gold",
        "violet",
        "green",
        "orange",
        "black",
        "grey",
    ];
    return order.sort((a, b) => amount(a) - amount(b)).slice(0, count);
};
