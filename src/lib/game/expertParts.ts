/** What expert mode changes. Each part is a house rule of its own. */
import type { HouseRules } from "./model";

export const EXPERT_PARTS = [
    {
        id: "xWeather",
        name: "Weather questions",
        hint: "Warmer, windier, wetter: higher or lower than at the seekers",
    },
    {
        id: "xNo",
        name: "Double cards for a “no”",
        hint: "Matching, radar, thermometer: draw 2, keep 1. For a “no”: draw 4, keep 2",
    },
    {
        id: "xOnce",
        name: "No question twice",
        hint: "Until all others of its category were asked. A veto does not count",
    },
    {
        id: "xBook",
        name: "Expert question list",
        hint: "New matching questions, such as elevation or nearest sea. No measuring, no tentacles",
    },
    {
        id: "xDistances",
        name: "Expert distances",
        hint: "Fewer sizes of radar and thermometer, none of your own",
    },
    {
        id: "xPhotos",
        name: "Expert photos",
        hint: "20 other photos in place of the usual ones",
    },
    {
        id: "xCurses",
        name: "Expert curses",
        hint: "Adds the new curses to the list",
    },
    {
        id: "xVeto",
        name: "Hiders start with a veto",
        hint: "A reminder during the hiding time",
    },
] as const satisfies { id: keyof HouseRules; name: string; hint: string }[];

export type ExpertPart = (typeof EXPERT_PARTS)[number]["id"];
export type ExpertRules = Pick<HouseRules, ExpertPart>;

/** Those which are on. */
export const expertParts = (rules: ExpertRules) =>
    EXPERT_PARTS.filter(({ id }) => rules[id] === true);

export const isFullExpert = (rules: ExpertRules) =>
    expertParts(rules).length === EXPERT_PARTS.length;

/** All of them on or off, as a change of the house rules. */
export const wholeExpert = (on: boolean): ExpertRules =>
    Object.fromEntries(EXPERT_PARTS.map(({ id }) => [id, on || undefined]));

/** "Off", "All on" or which ones. */
export const expertText = (rules: ExpertRules) => {
    const on = expertParts(rules);
    if (on.length === 0) return "Off";
    return isFullExpert(rules)
        ? "All on"
        : `Only: ${on.map((x) => x.name).join(", ")}`;
};
