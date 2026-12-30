import { ICON_COLORS } from "@/maps/api/constants";
import type { Question, Questions } from "@/maps/schema";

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
    /** Text and icons on `fill`; at least 4.5:1. */
    ink: string;
    pattern: Pattern;
    /** What friends without colourblind mode call it. */
    name: string;
}

const WHITE = "#FFFFFF";
const INK = "#14202B";

const STANDARD: Record<PinColor, Omit<PinStyle, "pattern" | "name">> = {
    black: { fill: "#3D3D3D", ink: WHITE },
    blue: { fill: "#1F6FB2", ink: WHITE },
    gold: { fill: "#FFD326", ink: INK },
    green: { fill: "#1F7A1D", ink: WHITE },
    grey: { fill: "#6B6B6B", ink: WHITE },
    orange: { fill: "#E8892B", ink: INK },
    red: { fill: "#CB2B3E", ink: WHITE },
    violet: { fill: "#9C2BCB", ink: WHITE },
};

/**
 * Same colour names as the standard set, so "the blue pin" is blue for
 * everyone, but with shades that differ in brightness. Chosen by search for
 * the largest smallest difference with protanopia (and deuteranopia).
 */
const COLORBLIND: Record<PinColor, PinStyle> = {
    black: { fill: "#060606", ink: WHITE, pattern: "solid", name: "black" },
    blue: { fill: "#114A78", ink: WHITE, pattern: "diagonal", name: "blue" },
    gold: { fill: "#F4DE1F", ink: INK, pattern: "dots", name: "yellow" },
    green: {
        fill: "#347848",
        ink: WHITE,
        pattern: "horizontal",
        name: "green",
    },
    grey: { fill: "#BFBFBF", ink: INK, pattern: "vertical", name: "grey" },
    orange: { fill: "#FF8D05", ink: INK, pattern: "grid", name: "orange" },
    red: { fill: "#76191A", ink: WHITE, pattern: "zigzag", name: "red" },
    violet: {
        fill: "#B64BFA",
        ink: "#000000",
        pattern: "checks",
        name: "purple",
    },
};

/** The one source for the colour of a question's card and its pins. */
export const pinStyle = (color: PinColor, colorblind: boolean): PinStyle =>
    colorblind
        ? COLORBLIND[color]
        : {
              ...STANDARD[color],
              pattern: "solid",
              name: COLORBLIND[color].name,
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
    question && pinStyle(usedColors(question)[0], colorblind).fill;

/** The least used colours, so that neighbouring questions rarely share one. */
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
