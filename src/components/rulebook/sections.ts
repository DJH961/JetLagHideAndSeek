/**
 * The rules in our own words. Numbers come from the same places as the app's
 * behaviour, so that text and app never differ.
 */
import {
    type Edition,
    EDITIONS,
    formatDistance,
    type GameSize,
} from "@/lib/edition";
import { DEFAULT_RULES } from "@/lib/game/model";
import { PHOTO_GENERAL, PHOTO_RULES } from "@/lib/game/photoRules";
import {
    answerMinutes,
    type AskType,
    CARDS,
    HIDING_MINUTES,
    PLANNING_MINUTES,
} from "@/lib/game/rules";

export interface Part {
    heading?: string;
    text?: string[];
    list?: string[];
}

export interface RuleSection {
    id: string;
    title: string;
    parts: Part[];
}

const SIZES: GameSize[] = ["small", "medium", "large"];
const SIZE_NAMES: Record<GameSize, string> = {
    small: "Small",
    medium: "Medium",
    large: "Large",
};
/** How many of the thermometer distances each size has. */
const THERMOMETERS: Record<GameSize, number> = {
    small: 2,
    medium: 3,
    large: 4,
};

const cards = (type: AskType) =>
    `For an answer the hiders draw ${CARDS[type].draw} cards and keep ${CARDS[type].keep}.`;

const within = (type: AskType) =>
    `The hiders have ${answerMinutes(type, "medium")} minutes to answer.`;

const PLACES =
    "amusement park, zoo, aquarium, golf course, museum, cinema, hospital, library, foreign consulate";

const photoTime = () =>
    SIZES.map(
        (size) => `${SIZE_NAMES[size]} ${answerMinutes("photo", size)}`,
    ).join(", ");

const photoParts = (): Part[] =>
    PHOTO_RULES.map((rule) => ({
        heading: `${rule.name} (${
            rule.sizes.length === SIZES.length
                ? "all sizes"
                : rule.sizes.map((s) => SIZE_NAMES[s].toLowerCase()).join(", ")
        })`,
        list: rule.must,
        text: rule.note ? [rule.note] : undefined,
    }));

export const ruleSections = (edition: Edition): RuleSection[] => {
    const chosen = EDITIONS[edition];
    const metric = edition === "metric";
    const bySize = (value: (size: GameSize) => string) =>
        SIZES.map((size) => `${SIZE_NAMES[size]}: ${value(size)}`);

    return [
        {
            id: "round",
            title: "Course of a round",
            parts: [
                {
                    list: [
                        "One team hides, the others seek together. Seekers share their live location, hiders do not.",
                        "Hiding time: the hiders travel to their station.",
                        "Seeking: the seekers ask questions and the hiders answer.",
                        "Endgame: the seekers are in the hiding zone on foot.",
                        "Found: the clock stops.",
                        `Then up to ${PLANNING_MINUTES} minutes of planning before the next hiding time.`,
                    ],
                },
                {
                    heading: "Pause",
                    text: [
                        "Anyone may pause for safety or comfort. All timers stop. Carry on from the same places.",
                    ],
                },
            ],
        },
        {
            id: "hiding",
            title: "Hiding time and zones",
            parts: [
                {
                    heading: "Hiding time",
                    list: bySize((s) => `${HIDING_MINUTES[s]} minutes`),
                    text: ["Seekers cannot ask during the hiding time."],
                },
                {
                    heading: "Hiding zone radius",
                    list: bySize((s) =>
                        formatDistance(chosen.hidingRadius[s]),
                    ),
                },
                {
                    text: [
                        "The zone is a circle around a station in play. The hiders stay inside it until found, and move freely in it until the endgame.",
                        "Where several stations lie in the zone, one is fixed as yours. Questions about the station mean that one.",
                    ],
                },
            ],
        },
        {
            id: "asking",
            title: "Asking and time limits",
            parts: [
                {
                    list: [
                        "One question at a time: the next one after the answer.",
                        `${answerMinutes("radius", "medium")} minutes to answer. Photos, in minutes: ${photoTime()}.`,
                        "Answer truthfully. The internet is allowed, Street View and the like are not.",
                        "The same question may be asked again. The hiders then draw twice, as two separate draws; three times for the third time, and so on.",
                        '"I cannot answer" counts as an answer and gives cards.',
                    ],
                },
                {
                    heading: "Map app and places",
                    text: [
                        "Both sides use the same map app. In Google Maps a place counts with 5 reviews or more, unless everyone agrees otherwise. Places outside the game area do not exist.",
                        "The seekers have to make clear what they mean.",
                    ],
                },
            ],
        },
        {
            id: "radius",
            title: "Radar",
            parts: [
                {
                    text: [
                        "Are you within this distance of me? Yes or no.",
                        "It is about where the hider is (the station before the endgame), not about the whole zone.",
                        within("radius"),
                        cards("radius"),
                    ],
                },
                {
                    heading: "Distances",
                    list: [
                        ...chosen.radar.map(formatDistance),
                        "Any distance you choose",
                    ],
                },
            ],
        },
        {
            id: "thermometer",
            title: "Thermometer",
            parts: [
                {
                    text: [
                        "Tell the hiders you start and send your location. Travel at least the distance in a straight line, then send your new location.",
                        "Hotter if you ended up closer to the hider than you started, otherwise colder.",
                        within("thermometer"),
                        cards("thermometer"),
                    ],
                },
                {
                    heading: "Distances",
                    list: bySize((s) =>
                        chosen.thermometer
                            .slice(0, THERMOMETERS[s])
                            .map(formatDistance)
                            .join(", "),
                    ),
                },
            ],
        },
        {
            id: "tentacles",
            title: "Tentacles",
            parts: [
                {
                    text: [
                        "Of all places of one kind within reach of the seekers: which one is nearest to you? The hiders name it. If the hider is not within that reach, they say so.",
                        "Not in small games.",
                        within("tentacles"),
                        cards("tentacles"),
                    ],
                },
                {
                    heading: `Medium and large, within ${formatDistance(chosen.tentacles.near)}`,
                    list: ["Museums", "Libraries", "Cinemas", "Hospitals"],
                },
                {
                    heading: `Large only, within ${formatDistance(chosen.tentacles.far)}`,
                    list: [
                        "Metro lines",
                        "Zoos",
                        "Aquariums",
                        "Amusement parks",
                    ],
                },
            ],
        },
        {
            id: "matching",
            title: "Matching",
            parts: [
                {
                    text: [
                        "Is your nearest one the same as mine? Yes or no.",
                        "If there is none in the game area, that is the answer, and it still gives cards.",
                        within("matching"),
                        cards("matching"),
                    ],
                },
                {
                    heading: "About",
                    list: [
                        "Commercial airport (one with flights on Google Flights)",
                        "Transit line: ask while riding a moving vehicle. Yes if it stops at the hider's station; passing through is no.",
                        "Length of the station name, counting spaces and hyphens",
                        "Street or path (it ends where its name changes)",
                        "Administrative divisions, 1st to 4th level",
                        "Mountain, landmass, park",
                        `${PLACES}`,
                    ],
                },
                {
                    text: [
                        "Distances to places go to their icon on the map, not to their edge.",
                    ],
                },
            ],
        },
        {
            id: "measuring",
            title: "Measuring",
            parts: [
                {
                    text: [
                        "Compared to me, are you closer to it or further from it?",
                        "If there is none in the game area, that is the answer, and it still gives cards.",
                        within("measuring"),
                        cards("measuring"),
                    ],
                },
                {
                    heading: "About",
                    list: [
                        "Commercial airport, high speed train line, rail station (metro counts)",
                        "Border: international, 1st or 2nd level division",
                        "Sea level (your altitude)",
                        "Body of water (named on the map, no pools), coastline, mountain, park",
                        `${PLACES}`,
                    ],
                },
            ],
        },
        {
            id: "photo",
            title: "Photo",
            parts: [
                {
                    text: [
                        "Send me a photo of something. It has to meet every condition.",
                        `Minutes to answer: ${photoTime()}.`,
                        cards("photo"),
                        "In the app photos are deleted from the server after 30 days.",
                    ],
                    list: PHOTO_GENERAL,
                },
                ...photoParts(),
            ],
        },
        {
            id: "cards",
            title: "Cards and what they give",
            parts: [
                {
                    heading: "Draw and keep",
                    list: (
                        [
                            ["Matching", "matching"],
                            ["Measuring", "measuring"],
                            ["Thermometer", "thermometer"],
                            ["Radar", "radius"],
                            ["Tentacles", "tentacles"],
                            ["Photo", "photo"],
                        ] as const
                    ).map(
                        ([name, type]) =>
                            `${name}: draw ${CARDS[type].draw}, keep ${CARDS[type].keep}`,
                    ),
                    text: [
                        "No cards for a late answer, a veto or the question which was randomized away.",
                        "Hand limit is 6 cards. Above that, play or discard at once.",
                    ],
                },
                {
                    heading: "Time bonus",
                    text: [
                        "Adds to the hiding time if still in hand when found. The values depend on the game size.",
                    ],
                },
                {
                    heading: "Powerups",
                    list: [
                        "Veto and Randomize (see below)",
                        "Discard 1 to draw 2, or discard 2 to draw 3",
                        "Draw 1 and hold one card more",
                        "Duplicate: a copy of another card in hand",
                        "Move: set up a new zone while the clock stands and the seekers wait without asking. Discard the whole hand and tell them your old station. Not in the endgame.",
                    ],
                },
                {
                    heading: "Curses",
                    text: ["Hinder the seekers, at a cost printed on the card."],
                },
            ],
        },
        {
            id: "veto",
            title: "Veto and Randomize",
            parts: [
                {
                    heading: "Veto",
                    text: [
                        "Played instead of answering: no answer and no cards. The question counts as asked.",
                        "In the printed rules it may be asked again at double cost.",
                        DEFAULT_RULES.veto === "block"
                            ? "Our house rule, and the usual setting: it is blocked for the rest of the round. This can be changed in the settings."
                            : "The settings can block it for the rest of the round instead.",
                    ],
                },
                {
                    heading: "Randomize",
                    text: [
                        "Played instead of answering: a random open question of the same category is asked instead.",
                        "The printed rules draw a different one. Our usual setting may draw the same one again, and gives the full time to answer anew; instead only the time left can run on. Both can be changed in the settings.",
                        "The original question does not count as asked and gives no cards.",
                    ],
                },
            ],
        },
        {
            id: "curses",
            title: "Curses",
            parts: [
                {
                    list: [
                        "Some curses stop the seekers from asking, for a time or until a task is done.",
                        "Only one curse which blocks questions or transit at a time.",
                        "Seekers tell the hiders when they have cleared a curse.",
                        "What each curse does is written on its card.",
                    ],
                },
            ],
        },
        {
            id: "endgame",
            title: "Endgame and Found",
            parts: [
                {
                    heading: "Endgame",
                    list: [
                        "Starts when the seekers are in the hiding zone and off transit.",
                        "The hider stays in one spot, where they are at that moment.",
                        `The spot is open to the public and within ${metric ? "3 m" : "10 feet"} of a road or path on the map.`,
                        "Answers now count from the exact spot, before from the station.",
                        'A question which has become impossible gets "I cannot answer", with cards.',
                    ],
                },
                {
                    heading: "Found",
                    text: [
                        `The seekers have spotted the hider and are within ${metric ? "1.5 m" : "5 feet"}. The clock stops and time bonus cards in hand are added.`,
                    ],
                },
            ],
        },
        {
            id: "deductions",
            title: "Time deductions",
            parts: [
                {
                    heading: "Late answer",
                    text: [
                        "From the deadline until the answer the hiding clock stands still, and there are no cards.",
                    ],
                },
                {
                    heading: "Unfair answer (our rule)",
                    text: [
                        "Either side may propose minutes to take off. They count only when both sides agree.",
                    ],
                },
            ],
        },
        {
            id: "results",
            title: "Results",
            parts: [
                {
                    list: [
                        "Hiding time, without pauses and late time, plus bonuses, minus agreed deductions.",
                        "The longest single run wins. Several rounds are not added up.",
                        "Usually every team hides equally often.",
                    ],
                },
            ],
        },
    ];
};

const textOf = (section: RuleSection) =>
    [
        section.title,
        ...section.parts.flatMap((part) => [
            part.heading ?? "",
            ...(part.text ?? []),
            ...(part.list ?? []),
        ]),
    ]
        .join(" ")
        .toLowerCase();

/** Sections holding every word of the search. */
export const searchSections = (sections: RuleSection[], query: string) => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return sections.filter((section) => {
        const text = textOf(section);
        return words.every((word) => text.includes(word));
    });
};
