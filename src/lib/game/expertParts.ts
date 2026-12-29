/**
 * House rules which come from the expert pack. Each is a regular rule of its
 * own, for any game; "expert mode" only switches on all of them together.
 */
import type { HouseRules } from "./model";

export const EXPERT_PARTS = [
    {
        id: "xWeather",
        name: "Weather questions",
        hint: "All five: is it higher or lower than at the seekers?",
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
        hint: "All new matching questions. No measuring, no tentacles, no station names",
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
export type ExpertRules = Pick<HouseRules, ExpertPart | "picks">;

/** Questions of the pack which can also be used one by one, by subject. */
export const SINGLES = [
    { subject: "weather:temperature", name: "Temperature" },
    { subject: "weather:humidity", name: "Humidity" },
    { subject: "weather:wind", name: "Wind speed" },
    { subject: "weather:rain", name: "Chance of rain" },
    { subject: "weather:air", name: "Air quality" },
    { subject: "matching:elevation", name: "Elevation" },
    { subject: "matching:landmass", name: "Landmass" },
    { subject: "matching:ecoregion", name: "Ecoregion" },
    { subject: "matching:sea", name: "Sea or ocean" },
    { subject: "matching:foreign-country", name: "Foreign country" },
    { subject: "matching:degree-lat", name: "Degree of latitude" },
    { subject: "matching:degree-lng", name: "Degree of longitude" },
    { subject: "matching:zoo-aquarium-full", name: "Zoo or aquarium" },
];
type Single = (typeof SINGLES)[number];

type QuestionRules = Pick<HouseRules, "xWeather" | "xBook" | "picks">;

const byRule = (subject: string, rules: QuestionRules) =>
    (subject.startsWith("weather:") ? rules.xWeather : rules.xBook) === true;

/** Whether a question of `SINGLES` can be asked. */
export const isSingleOn = (subject: string, rules: QuestionRules) =>
    rules.picks?.[subject] ?? byRule(subject, rules);

const isWeather = ({ subject }: Single) => subject.startsWith("weather:");
export const WEATHER_SINGLES = SINGLES.filter(isWeather);
export const MATCHING_SINGLES = SINGLES.filter((x) => !isWeather(x));

export const hasWeather = (rules: QuestionRules) =>
    WEATHER_SINGLES.some((x) => isSingleOn(x.subject, rules));

/** `picks` after switching one; only what differs from the rules is kept. */
export const pickSingle = (
    subject: string,
    on: boolean,
    rules: QuestionRules,
): Pick<HouseRules, "picks"> => {
    const others = { ...rules.picks };
    delete others[subject];
    const picks =
        on === byRule(subject, rules) ? others : { ...others, [subject]: on };
    return { picks: Object.keys(picks).length ? picks : undefined };
};

/** Picks which change something: "+weather:wind", "-matching:sea". */
export const pickCodes = (rules: QuestionRules) =>
    SINGLES.filter(
        ({ subject }) => isSingleOn(subject, rules) !== byRule(subject, rules),
    ).map(
        ({ subject }) => `${isSingleOn(subject, rules) ? "+" : "-"}${subject}`,
    );

/** Those which are on. */
export const expertParts = (rules: ExpertRules) =>
    EXPERT_PARTS.filter(({ id }) => rules[id] === true);

export const isFullExpert = (rules: ExpertRules) =>
    expertParts(rules).length === EXPERT_PARTS.length &&
    SINGLES.every((x) => isSingleOn(x.subject, rules));

/** All of them on or off, as a change of the house rules. */
export const wholeExpert = (on: boolean): ExpertRules => ({
    ...Object.fromEntries(EXPERT_PARTS.map(({ id }) => [id, on || undefined])),
    picks: undefined,
});

/** For lists: "Off", "On" or how much of it. */
export const expertState = (rules: ExpertRules) => {
    if (isFullExpert(rules)) return "On";
    const count = expertParts(rules).length;
    return count ? `${count} of ${EXPERT_PARTS.length} parts on` : "Off";
};

/** Which of it holds, by name; empty for a usual game. */
export const expertNames = (rules: ExpertRules) => [
    ...expertParts(rules).map((x) => x.name),
    ...SINGLES.filter(
        ({ subject }) => isSingleOn(subject, rules) && !byRule(subject, rules),
    ).map((x) => x.name),
    ...SINGLES.filter(
        ({ subject }) => !isSingleOn(subject, rules) && byRule(subject, rules),
    ).map((x) => `no ${x.name.toLowerCase()}`),
];
