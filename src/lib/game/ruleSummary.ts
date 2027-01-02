/** The house rules in words, in the four groups of the set-up. */
import { regionalCategories } from "@/components/cards/categories";
import type { Edition, GameSize } from "@/lib/edition";
import type { SetupPage } from "@/lib/gameTab";

import {
    type CurseGroup,
    curseGroupsOf,
    cursesText,
    ownCursesText,
} from "./curseGroups";
import { appCardsText, distanceText } from "./flow";
import { type HouseRules, UNDO_SECONDS } from "./model";
import { photosInPlay } from "./photoRules";
import { restText } from "./rests";
import {
    choicesOf,
    CUSTOM_CHOICES,
    LENGTH_COMPARE,
    LEVEL_CHOICES,
    type Preset,
    PRESET_NAMES,
    type QuestionChoice,
    type QuestionKind,
    regionalChoices,
} from "./ruleChoices";
import {
    answerMinutes,
    freeDistance,
    hasShortList,
    isAsked,
    levelTentacles,
    offeredDistances,
    regionOn,
    tentacleDistances,
    tentacleOffers,
    tentacleSetting,
    tentacleText,
    withoutRegion,
} from "./rules";

export type RuleGroupId = "questions" | "asking" | "cards" | "map";

export interface RuleLine {
    title: string;
    /** What holds now. */
    text: string;
    /** Where it is changed. */
    page: SetupPage;
    /** What differs from a standard game, as part of a sentence. */
    own?: string;
    /** Not touched by choosing Standard or Expert. */
    stays?: boolean;
    /** What of a line which stays goes all the same. */
    goes?: string;
}

export interface RuleGroup {
    id: RuleGroupId;
    title: string;
    lines: RuleLine[];
}

export const RULE_GROUPS: Record<RuleGroupId, string> = {
    questions: "Questions",
    asking: "Asking and answering",
    cards: "Cards and curses",
    map: "Rests and map edge",
};

/** "with A, with B", or "3 more" when that would be long. */
const some = (list: QuestionChoice[], word: "with" | "without") =>
    !list.length
        ? ""
        : list.length <= 2
          ? list.map((x) => `${word} ${x.name}`).join(", ")
          : `${list.length} ${word === "with" ? "more" : "fewer"}`;

const questionLine = (
    kind: QuestionKind,
    title: string,
    allRules: HouseRules,
): RuleLine => {
    const all = choicesOf(kind);
    // The regional game is said in a line of its own
    const rules = withoutRegion(allRules);
    const count =
        all.filter((x) => x.group !== "Custom" && isAsked(x.subject, allRules))
            .length +
        (kind === "weather" ? 0 : regionalCategories(kind, allRules).length);
    const on = all.filter((x) => isAsked(x.subject, rules));
    const more = on.filter((x) => !isAsked(x.subject, {}));
    const fewer = all.filter(
        (x) => isAsked(x.subject, {}) && !isAsked(x.subject, rules),
    );
    const levelsOff = LEVEL_CHOICES.filter(
        (x) =>
            x.kind === kind &&
            isAsked(x.question, rules) &&
            !isAsked(x.subject, rules),
    ).length;
    const differs = [
        some(more, "with"),
        some(fewer, "without"),
        kind === "matching" && rules.xLevels && "large divisions only",
        levelsOff > 0 &&
            `without ${levelsOff} ${levelsOff === 1 ? "level" : "levels"} of divisions`,
        kind === "matching" &&
            isAsked("matching:same-length-station", rules) &&
            !isAsked(LENGTH_COMPARE, rules) &&
            "station names by same length only",
    ].filter(Boolean);
    if (kind === "measuring" && rules.measuring === false) {
        return { title, text: "Left out", page: kind, own: "no measuring" };
    }
    if (kind === "weather") {
        const text = !on.length
            ? "Off"
            : on.length === all.length
              ? `All ${all.length}`
              : on.map((x) => x.name).join(", ");
        return {
            title,
            text,
            page: kind,
            own: on.length
                ? on.length === all.length
                    ? "weather"
                    : `weather: ${text.toLowerCase()}`
                : undefined,
        };
    }
    return {
        title,
        text: [`${count} questions`, ...differs].join(", "),
        page: kind,
        own: differs.length ? `${kind} ${differs.join(", ")}` : undefined,
    };
};

const tentacleLine = (
    all: HouseRules,
    size: GameSize,
    chosen: Edition,
): RuleLine => {
    const text = (rules: HouseRules | object) =>
        tentacleText(chosen, size, rules);
    const rules = withoutRegion(all);
    const level = text(tentacleSetting(rules));
    // Those the level leaves out are not missed one by one
    const fewer = choicesOf("tentacles").filter(
        ({ subject }) =>
            levelTentacles(size, rules).some(
                (x) => subject === `tentacles:${x}`,
            ) && !isAsked(subject, rules),
    );
    const custom = CUSTOM_CHOICES.filter(
        (x) =>
            x.kind === "tentacles" &&
            level !== "none" &&
            isAsked(x.subject, rules) !== isAsked(x.subject, {}),
    );
    const added = custom.filter((x) => isAsked(x.subject, rules));
    const gone = custom.filter((x) => !added.includes(x));
    const offers = tentacleOffers(size, rules).map((x) => x.subject);
    const reaches = tentacleDistances(chosen, rules);
    const more = choicesOf("tentacles").flatMap((x) =>
        x.other && offers.includes(x.subject)
            ? {
                  ...x,
                  name: `${x.short} within ${distanceText(reaches[x.other])}`,
              }
            : [],
    );
    const without = [
        some([...fewer, ...gone], "without"),
        some([...more, ...added], "with"),
    ]
        .filter(Boolean)
        .join(", ");
    const own = [
        level !== text({}) &&
            (level === "none" ? "no tentacles" : `tentacles ${level}`),
        without && (level === text({}) ? `tentacles ${without}` : without),
    ].filter(Boolean);
    return {
        title: "Tentacles",
        text: [upper(text(all)), text(all) !== "none" && without]
            .filter(Boolean)
            .join(", "),
        page: "tentacles",
        own: own.join(", ") || undefined,
    };
};

const distanceLine = (
    type: "radius" | "thermometer",
    title: string,
    rules: HouseRules,
    size: GameSize,
    chosen: Edition,
): RuleLine => {
    const radar = type === "radius";
    const page = radar ? "radar" : "thermometer";
    if (!isAsked(type, rules)) {
        return {
            title,
            text: "Left out",
            page,
            own: `no ${title.toLowerCase()}`,
        };
    }
    const free = freeDistance(type, rules);
    const name = title.toLowerCase();
    const own = [
        rules.distances?.[type]
            ? `own ${name} sizes`
            : hasShortList(type, rules) && `short ${name} list`,
        // The short radar list comes without
        free !== freeDistance(type, radar ? { xRadar: rules.xRadar } : {}) &&
            (free ? `any ${name} distance` : `listed ${name}s only`),
        radar && rules.longRadars && "wide radars",
    ].filter(Boolean);
    return {
        title,
        text: [
            offeredDistances(type, chosen, size, rules)
                .map(distanceText)
                .join(", "),
            free && "or any distance",
            radar && rules.longRadars && "also wider than the map",
        ]
            .filter(Boolean)
            .join(", "),
        page,
        own: own.join(", ") || undefined,
    };
};

const upper = (text: string) => text && text[0].toUpperCase() + text.slice(1);

const regionalLine = (rules: HouseRules): RuleLine[] => {
    const pack = regionOn(rules);
    if (!pack) return [];
    const { added } = regionalChoices(pack);
    const on = added.filter((x) => isAsked(x.subject, rules)).length;
    return [
        {
            title: "Regional questions",
            // Stays with the place, whichever set is chosen
            stays: true,
            text: `${pack.name}, ${on} of ${added.length} in play`,
            page: "questions",
            own: `regional questions of ${pack.name}`,
        },
    ];
};

export const ruleGroups = (
    rules: HouseRules,
    size: GameSize,
    chosen: Edition,
    /** By where they come from; without a place, none about it. */
    curses: CurseGroup[] = curseGroupsOf(rules),
    /** How many numbered curse cards were entered. */
    numbered = 0,
): RuleGroup[] => {
    const photos = photosInPlay(size, rules.photos, rules.xPhotos, rules);
    const ownPhotos = photosInPlay(size, rules.photos, rules.xPhotos, {});
    const usualPhotos = photosInPlay(size, undefined, false, {});
    const samePhotos =
        ownPhotos.map((x) => x.id).join() ===
        usualPhotos.map((x) => x.id).join();
    const minutes = answerMinutes("radius", size, rules);
    const photoMinutes = answerMinutes("photo", size, rules);
    const late = [
        rules.clockStops === false && "clock runs on",
        rules.noCards === true && "no cards",
        rules.clockStops !== false &&
            rules.lateResume === false &&
            "no resuming",
    ].filter(Boolean);
    const undo = rules.undoSeconds ?? UNDO_SECONDS;
    const randomize = [
        rules.randomizeSame === false && "never the same question",
        rules.randomizeTime === "rest" && "only the rest of the time",
    ].filter(Boolean);
    const cards = appCardsText(
        rules.appCards && [
            // Which curses it has is said with the curses
            [],
            !!rules.appCards.balanced,
        ],
    );
    const rests = rules.rests ?? [];
    return [
        {
            id: "questions",
            title: RULE_GROUPS.questions,
            lines: [
                questionLine("matching", "Matching", rules),
                questionLine("measuring", "Measuring", rules),
                distanceLine("radius", "Radar", rules, size, chosen),
                distanceLine("thermometer", "Thermometer", rules, size, chosen),
                tentacleLine(rules, size, chosen),
                {
                    title: "Photos",
                    text: `${photos.length} questions${rules.xPhotos ? ", the other list" : ""}`,
                    page: "photos",
                    own: rules.xPhotos
                        ? "the other photos"
                        : samePhotos
                          ? undefined
                          : `${ownPhotos.length} photos`,
                },
                questionLine("weather", "Weather", rules),
                ...(rules.paste
                    ? [
                          {
                              title: "Paste question",
                              text: "On",
                              page: "questions",
                              own: "pasting questions",
                          } satisfies RuleLine,
                      ]
                    : []),
                ...regionalLine(rules),
            ],
        },
        {
            id: "asking",
            title: RULE_GROUPS.asking,
            lines: [
                {
                    title: "Time to answer",
                    text: rules.noTimer
                        ? "No limit"
                        : `${minutes} min, photos ${photoMinutes} min`,
                    page: "asking",
                    own: rules.noTimer
                        ? "no time limit"
                        : minutes !== answerMinutes("radius", size) ||
                            photoMinutes !== answerMinutes("photo", size)
                          ? `${minutes} min to answer, photos ${photoMinutes} min`
                          : undefined,
                },
                {
                    title: "Late answers",
                    text:
                        [
                            rules.clockStops !== false && "Clock stops",
                            rules.noCards === true && "No cards",
                            rules.clockStops !== false &&
                                rules.lateResume === false &&
                                "No resuming",
                        ]
                            .filter(Boolean)
                            .join(", ") || "No consequence",
                    page: "asking",
                    own: late.length ? `late: ${late.join(", ")}` : undefined,
                },
                {
                    title: "Between waiting questions",
                    text: rules.queueGap === false ? "No break" : "1 min",
                    page: "asking",
                    own:
                        rules.queueGap === false
                            ? "no minute between waiting questions"
                            : undefined,
                },
                {
                    title: "After a veto",
                    text:
                        rules.veto === "block"
                            ? "Blocked"
                            : rules.xOnce
                              ? "May be asked again"
                              : "Again, 2x cost",
                    page: "asking",
                    own:
                        rules.veto === "again"
                            ? `vetoed questions again${rules.xOnce ? "" : " at 2x cost"}`
                            : undefined,
                },
                {
                    title: "Randomize",
                    text: `${rules.randomizeSame !== false ? "Can repeat" : "Never the same"}, ${rules.randomizeTime === "rest" ? "rest of the time" : "new time"}`,
                    page: "asking",
                    own: randomize.length
                        ? `Randomize: ${randomize.join(", ")}`
                        : undefined,
                },
                {
                    title: "No question twice",
                    text: rules.xOnce
                        ? "On"
                        : "Off. Asked again, a question costs 2x",
                    page: "asking",
                    own: rules.xOnce ? "no question twice" : undefined,
                },
                {
                    title: "Undo",
                    stays: true,
                    text: undo ? `${undo} s` : "Off",
                    page: "asking",
                    own:
                        undo === UNDO_SECONDS
                            ? undefined
                            : undo
                              ? `undo ${undo} s`
                              : "no undo",
                },
            ],
        },
        {
            id: "cards",
            title: RULE_GROUPS.cards,
            lines: [
                // Always said, as everybody has to know it
                {
                    title: "Hider cards",
                    stays: true,
                    text: upper(cards),
                    page: "cards",
                    own: rules.appCards ? `cards ${cards}` : cards,
                },
                {
                    title: "More cards for a “no”",
                    text: rules.xNo ? "On" : "Off",
                    page: "cards",
                    own: rules.xNo ? "more cards for a “no”" : undefined,
                },
                {
                    title: "First card",
                    text: rules.xVeto ? "A veto" : "None",
                    page: "cards",
                    own: rules.xVeto ? "a veto to start with" : undefined,
                },
                {
                    title: "Curses",
                    // Which cards are left out stays, the new ones do not
                    stays: true,
                    goes: rules.xCurses
                        ? "curses of the expert expansion"
                        : undefined,
                    text: cursesText(curses),
                    page: "curses",
                    own: ownCursesText(curses),
                },
                ...(numbered
                    ? [
                          {
                              title: "Numbered curse cards",
                              stays: true,
                              text: `${numbered}`,
                              page: "numbers" as const,
                              own: `${numbered} numbered curses`,
                          },
                      ]
                    : []),
            ],
        },
        {
            id: "map",
            title: RULE_GROUPS.map,
            lines: [
                {
                    title: "Rest times",
                    stays: true,
                    text: rests.map(restText).join(", ") || "None planned",
                    page: "map",
                    own: rests.length
                        ? `rest ${rests.map(restText).join(", ")}`
                        : undefined,
                },
                {
                    title: "Map edge",
                    stays: true,
                    text:
                        rules.edge === "zone"
                            ? "Full zone, also outside"
                            : "Only inside",
                    page: "map",
                    own:
                        rules.edge === "zone"
                            ? "hiding also outside the map"
                            : undefined,
                },
            ],
        },
    ];
};

/** What goes when one of the three sets is chosen, as lines of a list. */
export const ownChoices = (groups: RuleGroup[]) =>
    groups.flatMap(({ title, lines }) => {
        const own = lines.flatMap((x) => x.goes ?? ((!x.stays && x.own) || []));
        return own.length ? [`${title}: ${own.join("; ")}`] : [];
    });

/** One line for a group: what differs, else the name of the set. */
export const groupSummary = (
    { lines }: RuleGroup,
    preset: Preset | null = null,
) => {
    const book = preset === "standard";
    const own = lines.flatMap((x) => (book && !x.stays ? [] : (x.own ?? [])));
    return upper(own.join("; ")) || PRESET_NAMES[book ? "standard" : "common"];
};
