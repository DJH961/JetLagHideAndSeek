import { questionColours } from "@/lib/appearance";
import { type Kind, KIND_COLORS } from "@/lib/kinds";
import type { ICON_COLORS } from "@/maps/api/constants";
import type { Question, Questions } from "@/maps/schema";

/** Saved with each question; shown with "One per question". */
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
    /** Icons on `fill`. */
    icon: string;
    pattern: Pattern;
    /** What friends without colourblind mode call it. */
    name: string;
}

const WHITE = "#FFFFFF";
const INK = "#14202B";

/** For a pattern below text: it may only make that easier to read. */
export const patternInk = ({ ink }: PinStyle) => (ink === WHITE ? INK : WHITE);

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

/** The colours of a kind, for what is not about one question. */
export const kindStyle = (kind: Kind, colorblind: boolean): PinStyle => {
    const [pattern, name] = PATTERNS[kind];
    // A photo has no colour of its own; its pattern belongs to orange then
    const plain = kind === "photo" && questionColours.get() === "own";
    return {
        ...KIND_COLORS[kind],
        // White as in the show is too faint on the light colours
        icon: colorblind ? KIND_COLORS[kind].ink : WHITE,
        pattern: colorblind && !plain ? pattern : "solid",
        name,
    };
};

const STANDARD: Record<PinColor, { fill: string; ink: string }> = {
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
 * The same colour names, so "the blue pin" is blue for everyone, but shades
 * which differ in brightness, also with protanopia and deuteranopia.
 */
const COLORBLIND: Record<PinColor, Omit<PinStyle, "icon">> = {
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

/**
 * The one source for the colour of a question's card and its pins: that of its
 * kind or its own, as chosen in the settings. Both pins of a thermometer have
 * the same one.
 */
export const questionStyle = (
    question: Question,
    colorblind: boolean,
): PinStyle => {
    const color = usedColors(question)[0];
    if (questionColours.get() !== "own" || !COLORBLIND[color]) {
        return kindStyle(question.id, colorblind);
    }
    const style = {
        ...COLORBLIND[color],
        ...(!colorblind && { ...STANDARD[color], pattern: "solid" as const }),
    };
    return { ...style, icon: style.ink };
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
    question && questionStyle(question, colorblind).fill;

/**
 * The least used colours, so that questions rarely share one. Given to each
 * question whatever the setting here: another phone may show them.
 */
export const nextColors = (questions: Questions, count: number): PinColor[] => {
    // Of a thermometer only the first one is seen
    const uses = questions.map((question) => usedColors(question)[0]);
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
