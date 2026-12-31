/**
 * The rules in our own words. Numbers come from the same places as the app's
 * behaviour, so that text and app never differ.
 */
import {
    type Edition,
    EDITIONS,
    EXPERT_DISTANCES,
    formatDistance,
    type GameSize,
} from "@/lib/edition";
import { DEFAULT_RULES, type HouseRules, UNDO_SECONDS } from "@/lib/game/model";
import {
    bookPhotos,
    PHOTO_GENERAL,
    regionalPhotos,
} from "@/lib/game/photoRules";
import { PRESET_NAMES, presetOf } from "@/lib/game/ruleChoices";
import {
    answerMinutes,
    type AskType,
    CARDS,
    cardsOf,
    hasWeather,
    HIDING_MINUTES,
    PLANNING_MINUTES,
} from "@/lib/game/rules";

export interface Part {
    heading?: string;
    text?: string[];
    list?: string[];
    /** Shown as a picture with the time and the cards, not as text. */
    picture?: AskType;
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

const photoParts = ({ xPhotos, photos, regional }: HouseRules): Part[] =>
    [
        ...regionalPhotos({ regional }),
        ...bookPhotos(xPhotos),
        ...bookPhotos(!xPhotos).filter((x) => photos?.picked?.[x.id]),
    ].map((rule) => ({
        heading: `${rule.name} (${
            rule.sizes.length === SIZES.length
                ? "all sizes"
                : rule.sizes.map((s) => SIZE_NAMES[s].toLowerCase()).join(", ")
        })`,
        list: rule.must,
        text: rule.note ? [rule.note] : undefined,
    }));

/** What the two sets of house rules are, and what the added rules mean. */
const houseSection = (
    edition: Edition,
    rules: HouseRules,
    size: GameSize,
): RuleSection => {
    const list = EXPERT_DISTANCES[edition];
    const names = (kind: "radius" | "thermometer") =>
        SIZES.map(
            (x) =>
                `${SIZE_NAMES[x]}: ${list[kind][x].map(formatDistance).join(", ")}`,
        );
    const yes = cardsOf("radius", true);
    const no = cardsOf("radius", true, true);
    const preset = presetOf(rules, size);
    return {
        id: "house",
        title: "House rules, Standard and Expert",
        parts: [
            {
                text: [
                    `Under Game, Set-up you choose Standard or Expert, or set each rule by itself. This game: ${preset ? PRESET_NAMES[preset] : "rules of your own"}.`,
                    "Where a house rule is on and another section differs, the house rule is right. All in words, in the set-up, lists them.",
                ],
            },
            {
                heading: "What Expert sets",
                list: [
                    "Questions: other matching questions, no measuring, no tentacles, short lists for radar and thermometer, 20 other photos, and weather.",
                    "Asking and answering: no question twice until all others of its category were asked. Then the category starts afresh. A vetoed or randomized question does not count as asked.",
                    `Cards and curses: the curses of the expert expansion, a veto to start with, and more cards for a "no".`,
                    "The rules of Expert come from what players and viewers of the expert pack wrote down; check them against the real rule book.",
                ],
            },
            {
                heading: "Added matching questions",
                list: [
                    "The same degree of latitude or longitude. Small and medium games compare the first decimal too, without rounding: 49.69 and 49.61 are the same.",
                    "Zoo or aquarium is one question.",
                    "Foreign country: the nearest one you are not in. The app reads it so; the exact wording is not known.",
                    "Elevation: the same if the hiders are at most 30% higher or lower than the seekers, and always within 5 m. From a height map, not from your phone.",
                    "Ecoregion: by the map RESOLVE 2017. Nearest sea: of the seas and oceans the IHO lists.",
                    "Borders and coasts in the app can be off by up to a kilometer. It warns the hiders when it is close.",
                ],
            },
            { heading: "Short radar list", list: names("radius") },
            { heading: "Short thermometer list", list: names("thermometer") },
            {
                heading: "The other photos",
                list: [
                    "The sky for 5 minutes is a timelapse: send it in your group chat and tap that you did.",
                    "A random place: the app rolls the spot and the direction for the hiders. The dice of the book are not known, so every place in the zone is equally likely.",
                ],
            },
            {
                heading: "More cards for a “no”",
                list: [
                    `Matching, radar, thermometer: draw ${yes.draw}, keep ${yes.keep}`,
                    `The same with a "no" (outside, colder, different): draw ${no.draw}, keep ${no.keep}`,
                ],
            },
            {
                heading: "Curses and the first veto",
                text: [
                    "The curses of the expert expansion are a group of their own in the list. With cards in the app, one of each is in the deck, and the first veto comes out of it. No other card leaves the deck.",
                ],
            },
        ],
    };
};

const weatherSection = (rules: HouseRules): RuleSection => ({
    id: "weather",
    title: "Weather",
    parts: [
        {
            text: [
                hasWeather(rules)
                    ? "By house rule."
                    : "Only by house rule, off in this game.",
            ],
        },
        {
            list: [
                "Is it higher or lower at your place than at mine? Temperature, humidity, wind speed, chance of rain and air quality.",
                cards("weather"),
                "Chance of rain is for the whole day. A higher air quality number is worse air.",
                "With the same value on both sides the hiders choose the answer, so the map keeps those places either way.",
                "The values come from a weather model with points some kilometers apart. Both phones use the map sent with the question, whatever a thermometer says.",
            ],
        },
    ],
});

export const ruleSections = (
    edition: Edition,
    rules: HouseRules = DEFAULT_RULES,
    size: GameSize = "medium",
): RuleSection[] => {
    const chosen = EDITIONS[edition];
    const metric = edition === "metric";
    const bySize = (value: (size: GameSize) => string) =>
        SIZES.map((size) => `${SIZE_NAMES[size]}: ${value(size)}`);

    const sections: RuleSection[] = [
        {
            id: "round",
            title: "Course of a round",
            parts: [
                {
                    list: [
                        "One team hides, the others seek together. Each side is one team and stays together, however many you are. Seekers share their live location, hiders do not.",
                        "Hiding time: the hiders travel to their station.",
                        "Seeking: the seekers ask questions and the hiders answer.",
                        "Endgame: the seekers are in the hiding zone on foot.",
                        "Found: the clock stops.",
                        `Then up to ${PLANNING_MINUTES} minutes of planning before the next hiding time.`,
                    ],
                },
                {
                    heading: "Set-up and agreement",
                    list: [
                        "In a room, set the area, stations, zone radius, game size, hiding time, house rules and curse cards, and choose who hides.",
                        "At least one hider and one seeker agree, then the hiding time can start.",
                        "A change to the set-up makes agreements invalid and says what changed. Who hides is not part of it.",
                    ],
                },
                {
                    heading: "Locked during a game",
                    list: [
                        "House rules and stations only change when the other side agrees.",
                        "The area, game size, edition and zone radius cannot be changed.",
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
                    list: bySize((s) => formatDistance(chosen.hidingRadius[s])),
                },
                {
                    text: [
                        "The zone is a circle around a station in play. The hiders stay inside it until found, and move freely in it until the endgame.",
                        "Where several stations lie in the zone, one is fixed as yours. Questions about the station mean that one.",
                    ],
                },
            ],
        },
        houseSection(edition, rules, size),
        weatherSection(rules),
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
                        "The same distance counts as the same question, whatever the unit and whether it is a card size or your own.",
                        "What is left, under new questions, shows what has not been used yet.",
                        '"I cannot answer" counts as an answer and gives cards.',
                    ],
                },
                {
                    heading: "Undo",
                    text: [
                        `A misclick can be taken back alone for ${UNDO_SECONDS} seconds, set in the house rules. An answer held until the deadline can be taken back until then.`,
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
                    picture: "radius",
                    text: [within("radius"), cards("radius")],
                },
                {
                    text: [
                        "Are you within this distance of me? Yes or no.",
                        "It is about where the hider is (the station before the endgame), not about the whole zone.",
                    ],
                },
                {
                    heading: "Distances",
                    list: [...chosen.radar.map(formatDistance)],
                    text: [
                        "You may also type your own distance. House rules can list the sizes instead, standard ones on or off and own ones added. Then only those count.",
                        "A radar longer than the game area is wide is blocked, unless the house rules allow it.",
                    ],
                },
            ],
        },
        {
            id: "thermometer",
            title: "Thermometer",
            parts: [
                {
                    picture: "thermometer",
                    text: [within("thermometer"), cards("thermometer")],
                },
                {
                    text: [
                        "First send the start: choose the distance and send your location. Travel at least that far in a straight line, then send the end.",
                        "If you have not gone far enough, the app says how much is short before you send the end.",
                        "Warmer if you ended up closer to the hider than you started, otherwise colder.",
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
                    text: [
                        "House rules can switch these sizes on or off, add own ones, or allow any distance. Any distance is off at first.",
                    ],
                },
            ],
        },
        {
            id: "tentacles",
            title: "Tentacles",
            parts: [
                {
                    picture: "tentacles",
                    text: [within("tentacles"), cards("tentacles")],
                },
                {
                    text: [
                        "Of all places of one kind within reach of the seekers: which one is nearest to you? The hiders name it. If the hider is not within that reach, they say so.",
                        "Not in small games. House rules can change this, the distances, and which kinds there are.",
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
                    text: [
                        "Metro lines are subway and light rail lines, not trams or trains. Only their track inside the game area counts. Where lines share a track, any of them is right.",
                    ],
                },
            ],
        },
        {
            id: "matching",
            title: "Matching",
            parts: [
                {
                    picture: "matching",
                    text: [within("matching"), cards("matching")],
                },
                {
                    text: [
                        "Is your nearest one the same as mine? Yes or no.",
                        "If there is none in the game area, that is the answer, and it still gives cards.",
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
                        "More questions than in the rulebook, on unless a house rule leaves them out: major city, first letter of a division or station, transit type, and shorter or longer for a station's name. Measuring has major city, McDonald's and 7-Eleven.",
                        "An island in a lake counts to the land around it. Honorary consulates do not count.",
                    ],
                },
            ],
        },
        {
            id: "measuring",
            title: "Measuring",
            parts: [
                {
                    picture: "measuring",
                    text: [within("measuring"), cards("measuring")],
                },
                {
                    text: [
                        "Compared to me, are you closer to it or further from it?",
                        "If there is none in the game area, that is the answer, and it still gives cards.",
                    ],
                },
                {
                    heading: "About",
                    list: [
                        "Commercial airport, high speed train line, rail station (metro counts)",
                        "Border: international, 1st or 2nd level division",
                        "Sea level (your altitude; the app compares heights to about 15 m)",
                        "Body of water (a lake, pond, river, canal or sea with a name; no pools, no streams), coastline, mountain, park",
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
                ...photoParts(rules),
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
                        "No cards for a late answer or a veto. Randomize: you draw cards once, for the answer to the new question.",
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
                        "Draw 1 and hold one card more: count it up under Powerup, and the app reminds you of your limit",
                        "Duplicate: a copy of another card in hand",
                        "Move: set up a new zone while the clock stands and the seekers wait without asking. Discard the whole hand and tell them your old station. Not in the endgame. Play it under Powerup: the app tells them, stops the clock and switches the answers so far off.",
                    ],
                },
                {
                    heading: "Curses",
                    text: [
                        "Hinder the seekers, at a cost printed on the card.",
                    ],
                },
                {
                    heading: "Without real cards",
                    text: [
                        "Game, Set-up, Hider cards, Cards in the app: one hider's phone deals from the full deck and keeps the hand. Discards stay out until the next round. Card animations can be turned off in Settings, Advanced.",
                    ],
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
                            ? "Our house rule, and the usual setting: it is blocked for the rest of the round. This can be changed under Game, Set-up."
                            : "The house rules can block it for the rest of the round instead.",
                    ],
                },
                {
                    heading: "Randomize",
                    text: [
                        "Played instead of answering: a random open question of the same category is asked instead. It keeps the number of the original.",
                        "The printed rules draw a different one. House rules: whether the same one may be drawn again (usually yes), and whether the time to answer starts anew (usual) or only the rest runs on.",
                        "Either side draws it: the app picks one at random, or you enter the one you drew yourselves. A mistake can be changed for a short time.",
                        "The original question does not count as asked. You draw cards once, for the answer to the new question.",
                    ],
                },
            ],
        },
        {
            id: "curses",
            title: "Curses",
            parts: [
                {
                    heading: "Playing one",
                    list: [
                        "Hiders pick the curse from the searchable list, or type its name or the number on the card.",
                        "Add a photo of the card as proof. It can be sent without one. Some cards ask for a second picture, such as the car or the animal.",
                        "Where a card needs a die or a coin, use the one in the app, or enter what a real one showed.",
                        "Own curses can be saved before a game or typed during it.",
                        'While a question is open, "After the answer" plays it the moment the seekers see the answer, before their waiting question goes out.',
                        "Which curses are in play is set in the set-up, under Cards and curses. Each group of them can be left out, and so can each curse.",
                        "Numbered cards: in the set-up, say what each number stands for, by hand or from a file.",
                    ],
                },
                {
                    heading: "While it lasts",
                    list: [
                        "Some curses stop the seekers from asking, for a time or until a task is done.",
                        "Only one curse which blocks questions or transit at a time.",
                        'Seekers tap "We are done", and the hiders lift the curse or say not yet. Timed ones end by themselves.',
                        '"Rules in detail" under each curse says what counts, what happens after a miss and whether transit is allowed.',
                        "Clocks, counters and lists of a curse are the same on every phone. Dice are rolled on one.",
                        "Seekers add their photos one at a time, as many as the curse asks for. All of them are in the gallery, with the cards folded away below.",
                    ],
                },
                {
                    heading: "Waiting questions",
                    text: [
                        "If the question just answered had been waiting in line, the next one goes out a minute later, so that a curse fits in between.",
                    ],
                },
                {
                    heading: "Curses the app applies",
                    list: [
                        "Long Shot: the seekers get a circle on their map, guess a station in the app, and the phone of the hiders says right or wrong. A wrong or missing guess freezes them where they are.",
                        "Travel Agent: the hiders pick a place which is allowed. The seekers see it on their map, and the clock starts once they are there.",
                        "A curse may give away where the hiders are not, such as a U-Turn or a Landline. That goes on the seekers' map by itself. It is no question and has no number, but can be hidden like one.",
                        "Hangman: the word stays on the phone of the hider who chose it, which replies to each letter.",
                        "Prosperous Home: the hiding zone grows by half.",
                        "Tiny Home: the zone is halved and time bonus cards count one and a half times. Not in the endgame.",
                    ],
                },
            ],
        },
        {
            id: "traps",
            title: "Time traps",
            parts: [
                {
                    list: [
                        "Hiders lay it on any station of the game. The seekers are told which one.",
                        "It starts at 0 and grows in full steps: 4 min every 15 min (small), 6 min every 30 min (medium), 10 min every 60 min (large). No limit; pauses do not count.",
                        "It goes off once, when the seekers visit or pass through the station. Its value then is added to the hiding time.",
                        "Cards and curses do not multiply it.",
                    ],
                },
            ],
        },
        {
            id: "endgame",
            title: "Endgame and Found",
            parts: [
                {
                    heading: "For hiders",
                    list: [
                        "The endgame starts when seekers are in the zone and off transit. The app starts it from their location, and you can start or stop it yourself.",
                        "It can come and go: seekers may only be passing through.",
                        "What counts is the moment a question was asked: during the endgame it is answered from your spot, otherwise from your station.",
                        "In the endgame you stay in one spot. The app fixes it once it is set or confirmed, and GPS warns you when you leave it while the app is open.",
                        "To move after all, ask the seekers. They see the same question for a zone and for a spot, so it does not tell them of the endgame. The Move card allows either, Untethered Spirit any spot in the zone.",
                        `The spot is open to the public and within ${metric ? "3 m" : "10 feet"} of a road or path on the map.`,
                        'A question which has become impossible gets "I cannot answer", with cards.',
                    ],
                },
                {
                    heading: "For seekers",
                    list: [
                        "You never know for sure. Your endgame is a guess at a station, and the hiders are not told.",
                        '"Check" shows whether the answers so far fit the guess.',
                        "Stop it at any time, at no cost.",
                    ],
                },
                {
                    heading: "Edge of the map",
                    text: [
                        DEFAULT_RULES.edge === "zone"
                            ? "Our usual setting: the full zone counts, also outside the game area. House rules can limit hiding to inside."
                            : "Our usual setting: hide only inside the game area. House rules can allow the full zone, also outside it.",
                    ],
                },
                {
                    heading: "Found",
                    text: [
                        `The seekers have spotted the hider and are within ${metric ? "1.5 m" : "5 feet"}. Either side taps it, and the clock stops at that tap.`,
                        '"Not found yet" takes it back until the result is saved.',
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
                        "Resume lets the clock run on without the answer. Either side can tap it. The time until then stays off, and there are still no cards.",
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
                {
                    heading: "End screen and next round",
                    list: [
                        "The hiders enter their bonus cards, then the result is saved for everyone and the leaderboard opens.",
                        "Hiders may show where they hid. Nobody sees it without that tap.",
                        "Next round: choose the next hiders. Results stay.",
                    ],
                },
                {
                    heading: "Resets",
                    list: [
                        "Reset games: questions, clock, results, curses and agreements go. Area, stations, house rules, curse cards, settings and players stay.",
                        "Reset everything: all of this phone's saved data goes and it leaves the room.",
                    ],
                },
            ],
        },
    ];
    return sections.filter(
        ({ id }) =>
            (id !== "tentacles" || rules.tentacles !== "none") &&
            (id !== "measuring" || rules.measuring !== false),
    );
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
