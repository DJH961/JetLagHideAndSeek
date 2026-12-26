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

/** Okabe-Ito palette, made to stay distinct for all common types. */
const COLORBLIND: Record<PinColor, PinStyle> = {
    black: { fill: "#000000", ink: WHITE, pattern: "solid", name: "black" },
    blue: { fill: "#0072B2", ink: WHITE, pattern: "diagonal", name: "blue" },
    gold: { fill: "#F0E442", ink: INK, pattern: "dots", name: "yellow" },
    green: { fill: "#009E73", ink: INK, pattern: "horizontal", name: "green" },
    grey: { fill: "#56B4E9", ink: INK, pattern: "vertical", name: "grey" },
    orange: { fill: "#E69F00", ink: INK, pattern: "grid", name: "orange" },
    red: { fill: "#D55E00", ink: "#000000", pattern: "zigzag", name: "red" },
    violet: { fill: "#CC79A7", ink: INK, pattern: "checks", name: "purple" },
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

/** Position in the list, shown on the card and inside its pins. */
export const questionNumber = (questions: Questions, key: number) =>
    questions.findIndex((x) => x.key === key) + 1;

export const QUESTION_LABELS: Record<Question["id"], string> = {
    radius: "Radar",
    thermometer: "Thermometer",
    tentacles: "Tentacles",
    matching: "Matching",
    measuring: "Measuring",
};

const usedColors = (question: Question): PinColor[] =>
    question.id === "thermometer"
        ? [question.data.colorA, question.data.colorB]
        : [question.data.color];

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
