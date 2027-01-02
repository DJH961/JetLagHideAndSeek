/**
 * The rules in our own words. Numbers come from the same places as the app's
 * behaviour, so that text and app never differ.
 */
import { categoriesOf } from "@/components/cards/categories";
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
    isAsked,
    offeredDistances,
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
const cards = (type: AskType) =>
    `For an answer the hiders draw ${CARDS[type].draw} cards and keep ${CARDS[type].keep}.`;

const within = (type: AskType) =>
    `The hiders have ${answerMinutes(type, "medium")} minutes to answer.`;

const PLACES =
    "amusement park, zoo, aquarium, golf course, museum, cinema, hospital, library, foreign consulate";

/** What can be asked in this game, by name. */
const inPlay = (kind: "matching" | "measuring", rules: HouseRules): Part => ({
    heading: "In this game",
    text: [
        `${categoriesOf(kind, rules)
            .map((x) => x.name)
            .join(", ")}.`,
    ],
});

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
        title: "Standard, Expert and Common",
        parts: [
            {
                text: [
                    `Under Game, Set-up you choose Standard, Expert or Common, or set each rule by itself. This game: ${preset ? PRESET_NAMES[preset] : "rules of your own"}.`,
                    "Where a house rule is on and another section differs, the house rule is right. All in words, in the set-up, lists them.",
                ],
            },
            {
                heading: "What they are",
                list: [
                    "Standard: the rulebook as printed, with only its questions.",
                    "Expert: the expert expansion on top of the rulebook.",
                    "Common: the rulebook with the house rules most games use. A new game starts with it.",
                ],
            },
            {
                heading: "What Common changes",
                list: [
                    "A vetoed question is out for the round. The rulebook of the base game lets it be asked again at the higher cost; the expansion takes it out of the round too.",
                    "Randomize may draw the same question again.",
                    "A radar wider than the map is blocked.",
                    "A minute between two waiting questions, so that a curse fits in.",
                    "Either side may resume the clock while an answer is late.",
                    "Questions of the show and custom zones can be asked too.",
                ],
            },
            {
                heading: "What Expert sets",
                list: [
                    "Questions: other matching questions, no measuring, no tentacles, short lists for radar and thermometer, 20 other photos, and weather. Gone from matching are, among others, station name, street, mountain, amusement park and consulate; the section Matching lists what is left.",
                    "Asking and answering: no question twice until all others of its category were asked. Then the category starts afresh. A vetoed question counts as asked, a randomized one does not.",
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
                    heading: "Choosing the game size",
                    list: [
                        "Small: one town, a small city or part of a large one. 4 to 8 hours. Such as Lower Manhattan or Winston-Salem.",
                        "Medium: a large city, its surroundings or a region. About 1 day. Such as Hong Kong, New York or Greater London.",
                        "Large: a large region, a country or several small ones. 2 to 4 days. Such as Switzerland, Japan or New England.",
                    ],
                    text: [
                        `When you choose an area, the app sets a size by how large it is and, in between, by its stations. Hiding time and radius follow the rulebook. In a small area full of stations the radius starts at ${metric ? "250 m" : "⅛ mi"} (our rule). You can change all of it.`,
                    ],
                },
                {
                    heading: "Before the first round",
                    list: [
                        "Agree on one exact border, and leave out places which are not safe.",
                        "Agree which transit and which stations count. Everybody uses only those, hiders too.",
                        "Draw at random who hides first. Each side is best at most 4 players.",
                        "For several days, agree on the rests ahead, 10 hours or more. Everybody carries on from exactly the same place.",
                        "You may also agree when the whole game ends.",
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
                        "Area, stations, game size, edition, zone radius and house rules only change when the other side agrees.",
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
                    text: [
                        "The hiders go on foot and with the transit you agreed on. Seekers cannot ask during the hiding time.",
                        "If the time is over on the way, the zone is where the hiders are then.",
                        "The next hiding time starts at the last hiding spot.",
                    ],
                },
                {
                    heading: "Hiding zone radius",
                    list: bySize((s) => formatDistance(chosen.hidingRadius[s])),
                },
                {
                    text: [
                        "The zone is a circle around a station in play. The hiders stay inside it until found, and move freely in it until the endgame.",
                        "The middle is always a station. Where several stations lie in the zone, one is fixed as yours. Questions about the station mean that one.",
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
                    list: offeredDistances("radius", edition, size, rules).map(
                        formatDistance,
                    ),
                    text: [
                        "You may also type your own distance. House rules can list the sizes instead, standard ones on or off and own ones added. Then only those count.",
                        "Our rule: a radar longer than the game area is wide is blocked. The rulebook allows it, and the house rules can too.",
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
                        offeredDistances("thermometer", edition, s, rules)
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
                inPlay("matching", rules),
                {
                    heading: "What they mean",
                    list: [
                        "Commercial airport (one with flights on Google Flights)",
                        "Transit line: ask while riding a moving vehicle. Yes if it stops at the hider's station; passing through is no.",
                        "Length of the station name as the map shows it, counting spaces, hyphens and the word “station” if it is there",
                        "Street or path (it ends where its name changes, one without a name at each junction)",
                        "Administrative divisions, 1st to 4th level",
                        "Mountain, landmass, park",
                        `${PLACES}`,
                    ],
                },
                {
                    text: [
                        "Distances to places go to their icon on the map, not to their edge. Mini golf is no golf course.",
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
                inPlay("measuring", rules),
                {
                    heading: "What they mean",
                    list: [
                        `Commercial airport, rail station (metro counts), high speed train line (about ${metric ? "250 km/h on new lines and 200 km/h" : "155 mph on new lines and 125 mph"} on improved ones)`,
                        "Border: international, 1st or 2nd level division. The border of an enclave counts too",
                        "Sea level (your altitude; the app compares heights to about 15 m)",
                        "Body of water (a lake, pond, river, canal or sea with a name; no pools, no streams), mountain, park",
                        `Coastline: of the sea, a great lake, or water joined to them which is never narrower than ${metric ? "1.6 km" : "1 mile"}`,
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
                        `No cards for ${rules.noCards ? "a late answer or " : ""}a veto. Randomize: you draw cards once, for the answer to the new question.`,
                        "Hand limit is 6 cards. Above that, play or discard at once.",
                    ],
                },
                {
                    heading: "Time bonus",
                    text: [
                        "Adds to the hiding time if still in hand when found. The values depend on the game size.",
                        "A Duplicate still in hand counts as a second one of any time bonus there.",
                    ],
                },
                {
                    heading: "Powerups",
                    list: [
                        "Veto and Randomize (see below)",
                        "Discard 1 to draw 2, or discard 2 to draw 3. You need enough other cards for it",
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
                    heading: "Cards of the expansion pack",
                    list: [
                        "Time bonus of 5% or 10%: that share of your hiding time, without the other bonuses. Counted at the end, like any bonus.",
                        "A larger time bonus in minutes, and Discard 3 to draw 4.",
                        "Draw 2 and hold two cards more for the rest of the round.",
                        "Discard me: pays the whole cost of a curse if that cost is to discard cards.",
                        "Nothing: cannot be played and pays for nothing.",
                        "Time traps have a section of their own. The new curses are in the list of curses, each with its rules in detail.",
                    ],
                    text: [
                        "It has no new questions. Play with real cards, or choose the pack for the cards in the app.",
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
                        rules.veto === "block"
                            ? rules.xOnce
                                ? "In this game it counts as asked, so the others of its category come first."
                                : "In this game it is out for the rest of the round, as in the expansion."
                            : "The house rules can block it for the rest of the round instead, as in the expansion.",
                    ],
                },
                {
                    heading: "Randomize",
                    text: [
                        "Played instead of answering: a random open question of the same category is asked instead. It keeps the number of the original.",
                        "The printed rules draw a different one. Our house rules: whether the same one may be drawn again (usually yes), and whether the time to answer starts anew (usual) or only the rest runs on.",
                        "Either side draws it: the app picks one at random, or you enter the one you drew yourselves. A mistake can be changed for a short time.",
                        "If there is no answer to the new one, that is the answer.",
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
                        rules.queueGap === false
                            ? "If the question just answered had been waiting in line, the next one goes out at once."
                            : "Our rule: if the question just answered had been waiting in line, the next one goes out a minute later, so that a curse fits in between. House rules can switch it off.",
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
                        "A card of the expansion pack. Hiders lay it on any station of the game. The seekers are told which one.",
                        "It starts at 0 and grows in full steps: 4 min every 15 min (small), 6 min every 30 min (medium), 10 min every 60 min (large). No limit; pauses do not count.",
                        "It goes off once, when the seekers visit or pass through the station, that is, ride a line which runs through it. For a bus stop, on its side of the road. Its value then is added to the hiding time.",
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
                        "What counts is the moment a question was asked: during the endgame it is answered from your spot, otherwise from your station. A question with its pin inside your zone is answered from your spot too.",
                        "In the endgame you stay in one spot. The app fixes it once it is set or confirmed, and GPS warns you when you leave it while the app is open.",
                        "By the rulebook the spot is final. Our rule: to move after all, ask the seekers. They see the same question for a zone and for a spot, so it does not tell them of the endgame. Untethered Spirit allows any spot in the zone. The Move card is not for the endgame.",
                        `The spot is open to the public and within ${metric ? "3 m" : "10 feet"} of a road or path on the map, one the map would send you along on foot.`,
                        "It has to be open at all hours you play, so better no shop. If you are somewhere closed when the endgame starts, go to the nearest open place at once and stay there.",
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
                        '"Tapped by mistake" takes it back until the result is saved.',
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
                        rules.lateResume === false
                            ? "It cannot be resumed without the answer, as in the rulebook."
                            : "Our rule: Resume lets the clock run on without the answer. Either side can tap it. The time until then stays off, and there are still no cards. House rules can switch it off.",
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
            id: "tips",
            title: "Before you go",
            parts: [
                {
                    list: [
                        "Take water, something to eat, a charged battery and your tickets.",
                        "As hiders, look for a toilet and a dry place in the zone early, and take likely photos ahead.",
                        "Share your location with somebody who does not play.",
                        "Traffic rules, private ground and other people come before the game.",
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
                        "Usually every team hides once, or equally often.",
                        "After Found, all cards go back into the deck and are shuffled.",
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
            (id !== "measuring" || rules.measuring !== false) &&
            ((id !== "radius" && id !== "thermometer") || isAsked(id, rules)),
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
