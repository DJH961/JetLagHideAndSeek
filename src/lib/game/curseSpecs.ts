/**
 * What the app gives for each curse besides its text: what the hiders hand
 * over, how many pictures it takes, what helps the seekers, and the finer rules
 * people argue about. Numbers in braces as in `taskText`.
 */
import type { GameSize } from "@/lib/edition";

import type { Curse, PhotoRef } from "./model";

type BySize = [small: number, medium: number, large: number];

/** Something the hiders write down, for the seekers to match. */
export interface HandOver {
    id: string;
    label: string;
    type: "number" | "text" | "choice";
    unit?: string;
    options?: string[];
}

export type Tool =
    | { type: "dice"; dice: 1 | 2 }
    | { type: "coin" }
    /** Runs on every phone; `target` in minutes. */
    | { type: "watch"; minutes?: BySize; value?: string; label: string }
    | { type: "count"; label: string; value?: string; to?: number }
    | { type: "list"; items: string[] }
    | { type: "every"; minutes: number; label: string }
    /** Counts tries; after a miss they wait. */
    | { type: "meld"; minutes: BySize }
    | { type: "retry"; minutes: BySize; label: string; miss: string }
    | { type: "hangman" }
    | { type: "word" }
    | { type: "report"; label: string };

export interface CurseSpec {
    /** The finer rules, one line each. */
    details: string[];
    give?: HandOver[];
    /** What the hiders photograph besides the card. */
    subject?: string;
    /** It cannot be done without that picture. */
    needsSubject?: boolean;
    /** The hiders have to fill in `give` to play it. */
    needsGive?: boolean;
    /** What the seekers write down in return. */
    answer?: HandOver[];
    /** Their number has to be higher than the hiders' under the same id. */
    beat?: string;
    /** Or at least as high as the hiders' under this id. */
    reach?: string;
    /** What the seekers are reminded of whenever they ask. */
    whenAsking?: string;
    /** Something to be brought to the hiders, asked about at the catch. */
    keep?: string;
    /** How many photos the seekers send; absent: one, if they like. */
    shots?: number;
    tools?: Tool[];
    /** Played on a die: which numbers make it work. */
    cast?: number[];
    /** How far the seekers must be from the hiders, in metres, if known. */
    far?: BySize;
    /** A clock for the hiders while they pay the cost, in minutes. */
    castWatch?: { minutes: BySize; label: string; value?: string };
    /** No boarding of anything new until it is done. */
    noTransit?: boolean;
    link?: { label: string; url: string };
}

const EXPANSION_RULES =
    "https://rules.jetlagthegame.com/expansion/JLTG-Home-Game-Expansion-1-Rules.pdf";
const OFF = "Off transit means off the vehicle, and it has left.";
const WHOLE = "Only whole time bonus cards can be discarded.";

const text = (id: string, label: string): HandOver => ({
    id,
    label,
    type: "text",
});
const amount = (id: string, label: string, unit?: string): HandOver => ({
    id,
    label,
    type: "number",
    unit,
});

export const SPECS: Record<string, CurseSpec> = {
    /* Base game */
    "luxury-car": {
        details: [
            "Both sides look up what their car costs new, without extras, for example with an AI and the photo.",
            "Which car it is must be clear from the photo. The app compares the two prices.",
        ],
        give: [amount("price", "Price of the car", "€")],
        needsGive: true,
        answer: [amount("price", "Price of your car", "€")],
        beat: "price",
        subject: "Photo of the car",
        needsSubject: true,
        shots: 1,
    },
    "bridge-troll": {
        details: [
            "Any raised way for people, cars or trains is a bridge.",
            "Every seeker has some part of the body under it when the question goes out.",
        ],
        far: [2000, 10000, 50000],
        shots: 1,
    },
    "drained-brain": {
        details: [
            "The three questions are of different categories and cannot be asked again, also not at a higher cost.",
            "It can be played before drawing for an answer. The question just asked cannot be banned.",
        ],
    },
    "water-weight": {
        details: [
            "What they had with them before does not count. Any number of bottles, shared as they like.",
            "It may be put down while standing or on transit. More than 3 m away from every seeker counts as left behind.",
            "The water nearby must be on the map and not a pool.",
        ],
        keep: "the 2 litres each",
        shots: 1,
    },
    zoologist: {
        details: [
            "Wild: not a pet, not on a farm and not in a zoo. The photo must show enough to tell the class.",
            "Insects, spiders and the like all count as bugs. In doubt Wikipedia decides.",
        ],
        give: [
            {
                id: "class",
                label: "Class",
                type: "choice",
                options: [
                    "Bird",
                    "Mammal",
                    "Fish",
                    "Reptile",
                    "Amphibian",
                    "Bug",
                ],
            },
        ],
        subject: "Photo of the animal",
        needsSubject: true,
        shots: 1,
    },
    "egg-partner": {
        details: [
            "A real egg of any animal. Any crack, however small, counts as dead.",
            "It is a member of the team until the end: other curses for every seeker are for it too.",
        ],
        keep: "the egg, whole",
        shots: 1,
    },
    "jammed-door": {
        details: [
            "For every door into a building, shop, train or bus, not for doors inside the same building.",
            "Roll only once the door is in sight. After a miss, no other door of the same place either.",
            "The same door can be tried again after {5/10/15|5/10/15} min. The wait ends with the curse.",
        ],
        tools: [{ type: "dice", dice: 2 }],
    },
    "spotty-memory": {
        details: [
            "The app draws the category, and a new one after each question. The same one can come again.",
        ],
    },
    "bird-guide": {
        details: [
            "One try for the hiders, up to {5/10/15|5/10/15} min. It ends when the bird leaves the picture.",
            "The seekers may try as often as they like. Some part of the bird must be in the picture all the time.",
        ],
        give: [amount("seconds", "Time filmed", "seconds")],
        castWatch: {
            minutes: [5, 10, 15],
            label: "Bird in the picture",
            value: "seconds",
        },
        subject: "Photo of the bird",
        shots: 1,
        tools: [
            { type: "watch", value: "seconds", label: "Bird in the picture" },
        ],
    },
    "unguided-tourist": {
        details: [
            "The picture is from a street within 150 m of where they are now, not zoomed and level.",
            "It shows something built other than a road or kerb. No looking it up online.",
            "No transit until it is found.",
        ],
        subject: "Street view picture",
        needsSubject: true,
        shots: 1,
        noTransit: true,
    },
    "ransom-note": {
        details: [
            "At least 5 words, cut out of printed paper which was found and not printed for it.",
            "The meaning must be clear; pins and places can be sent as usual.",
            'The hiders first make "ransom note" the same way, without this card.',
        ],
        subject: "Photo of your note",
        shots: 1,
    },
    "mediocre-travel-agent": {
        details: [
            "The place is open to the public and within {500/500/1000 m|0.25/0.25/0.5 miles} of the seekers. It can be a small area such as a park or shop.",
            "It is farther from the hiders than the seekers are now, who are not on transit.",
            "They stay {5/5/10|5/5/10} min, send 3 photos and take any object along.",
            "The object must be with them when they find the hiders, else the hiders get the bonus.",
        ],
        keep: "the souvenir",
        shots: 3,
    },
    "impressionable-consumer": {
        details: [
            "The advert is out in the world, not on a phone, and at least 30 m from the product or place.",
            "A shop, product or place with entry counts, a public park does not. Pay for what was advertised.",
            "The next question gives the hiders no cards.",
        ],
        shots: 1,
    },
    "u-turn": {
        details: [
            "The next station is the next one where their service stops. The hiders may ask which it is.",
            "Only if another service leaves from there within {30/30/60|30/30/60} min.",
        ],
    },
    cairn: {
        details: [
            "The hiders have one try. Each rock touches only one other, and none is taken off again.",
            "The tower stands 5 seconds before the next rock. It has fallen once a rock other than the lowest touches the ground.",
            "Rocks are found, not bought. Spread them again afterwards.",
        ],
        give: [amount("rocks", "Height", "rocks")],
        subject: "Photo of your tower",
        shots: 1,
        tools: [{ type: "count", label: "Rocks", value: "rocks" }],
    },
    "distant-cuisine": {
        details: [
            "The name or menu names one country or a region of it, not several countries.",
            "The distance is from the hiders to the nearest point of the country.",
        ],
        give: [text("country", "Country of the food")],
        shots: 1,
    },
    "lemon-phylactery": {
        details: [
            "A real lemon each, on the outermost clothes or the skin.",
            "It must touch the seeker all the time. If one falls off, the hiders get the bonus.",
        ],
        keep: "all your lemons",
        shots: 1,
    },
    "gambler-s-feet": {
        details: [
            "One roll for everybody or one each. Steps in any direction count.",
            "Steps too many are made up for with the next rolls. Take extra steps where stopping is not safe.",
        ],
        tools: [{ type: "dice", dice: 1 }],
        cast: [1, 3, 5],
    },
    "hidden-hangman": {
        details: [
            "A real word of 5 letters in the language you play in. Seven wrong letters lose.",
            "After a loss the seekers wait 10 min. After {1/2/3|1/2/3} losses they wait once more, then it is over.",
            "No new transit until then. If the hiders take longer than 30 seconds to reply, it is over too.",
        ],
        tools: [{ type: "hangman" }],
        noTransit: true,
    },
    "endless-tumble": {
        details: [
            "The 30 m are measured flat. Only the throw and the slope move the die.",
            "A lost die, or one which does not lie flat, does not count.",
            "If the die hits somebody, the hiders get the bonus.",
        ],
        tools: [{ type: "count", label: "Throws" }],
        cast: [1, 2, 3, 4],
    },
    "right-turn": {
        details: [
            "Any road which goes off to the right counts. Not indoors or where there are no streets.",
            "Turn round only in a dead end, or if there is no way on or to the right for 300 m.",
        ],
    },
    "urban-explorer": {
        details: [
            "Not on a platform nor in a building of the station either. Right outside is fine.",
            "A question asked before the curse still gets its answer.",
        ],
    },
    "overflowing-chalice": {
        details: [
            "One more to draw, not to keep. The app adds it to what it tells you to draw.",
        ],
    },
    labyrinth: {
        details: [
            "The hiders draw for up to {10/20/30|10/20/30} min, from the first line on, without looking anything up.",
            "Starting over is fine, but the time runs on. There must be a way from start to end.",
        ],
        subject: "Photo of the maze",
        needsSubject: true,
        castWatch: { minutes: [10, 20, 30], label: "Time to draw" },
        shots: 1,
    },

    /* Expansion */
    "anonymous-benefactor": {
        details: [
            "A coin or note of 1 € or so, where anybody can take it. The hiders have done the same.",
            "Do not talk to strangers about the money.",
        ],
        tools: [{ type: "watch", label: "Waiting" }],
        shots: 1,
    },
    archaeologist: {
        details: [
            "Anything built by people counts. One trustworthy source must give the age of just this one.",
            "Rebuilt in part keeps its old year, rebuilt as a whole does not.",
        ],
        give: [amount("year", "Year built")],
        subject: "Photo of the building",
        needsSubject: true,
        shots: 1,
    },
    "bargain-hunter": {
        details: [
            "The price must be marked as reduced, in a shop which sells the thing there. Not online and not in a leaflet.",
        ],
        give: [amount("percent", "Discount", "%")],
        subject: "Photo of the price tag",
        needsSubject: true,
        shots: 1,
    },
    "blind-wanderer": {
        details: ["In a straight line from where the curse reached you."],
        far: [4000, 12000, 30000],
    },
    chasm: {
        details: [
            "The app rolls for each question. From 5 on it is asked as usual.",
        ],
    },
    clone: {
        details: [
            "Compare sleeves, trousers or skirt, glasses, hat and bag.",
            "Long sleeves go past the elbow, long trousers and skirts past the knee.",
            "Ask before you photograph anybody, or only describe them.",
        ],
        give: [text("looks", "What must match")],
        shots: 1,
    },
    "curious-explorer": {
        details: [
            "A museum is what the map app calls one. If it costs money or is closed when they arrive, waiting in the lobby or right outside counts.",
            OFF,
        ],
        tools: [
            { type: "watch", minutes: [10, 20, 30], label: "In the museum" },
        ],
        shots: 1,
    },
    "data-leak": {
        details: [
            "Line, where you get on and where you get off. Tell at once if you are forced to change.",
            WHOLE,
        ],
        tools: [{ type: "report", label: "Line, from, to" }],
    },
    "divine-blessing": {
        details: ["The app counts it in when it tells you what to keep."],
    },
    "empty-mind": {
        details: [
            "The three cards never come into the hand: each is played the moment it is chosen.",
            "Choose them before the next question.",
        ],
        tools: [{ type: "list", items: ["Card 1", "Card 2", "Card 3"] }],
    },
    "express-route": {
        details: [
            WHOLE,
            "If you are not on transit, it holds from the next time you board.",
        ],
    },
    "featherless-flight": {
        details: [
            "Any shape, but only of paper. Throwing from higher up is allowed. The hiders have one official throw.",
            "The plane is fetched after each throw.",
        ],
        give: [amount("metres", "Distance flown", "m")],
        tools: [{ type: "count", label: "Throws" }],
        shots: 1,
    },
    "5-minute-king": {
        details: [
            "Take them out for the rest of the round and shuffle the deck.",
        ],
    },
    freewheeler: {
        details: [
            "The vehicle must be moving when the question goes out. Standing at a stop does not count.",
        ],
        far: [4000, 8000, 80000],
    },
    "gilded-inquiry": {
        details: [
            "The secret question is vetoed as by the card: no answer, and out for the round. The hiders then draw and keep 3 cards.",
            "The next question gives the hiders no cards.",
        ],
    },
    "grass-toucher": {
        details: [
            "Streets with a name on the map count, footpaths without do not.",
        ],
        shots: 1,
    },
    "hide-and-seek-ception": {
        details: [
            OFF,
            "The others close their eyes while the one who hides goes, out of sight of them.",
            "The one who hides may call or write once in place. Nothing more is said after that.",
        ],
        tools: [{ type: "watch", label: "Searching" }],
        shots: 1,
    },
    "impenetrable-fog": {
        details: [
            "A crossing is wherever you can turn onto another way with a name. Number the ways before you roll.",
            "With more than six ways, use a random number.",
        ],
        tools: [{ type: "dice", dice: 1 }],
        cast: [2, 4, 6],
    },
    landline: {
        details: [
            "Unplugged, the phone may be used for safety and private calls, not for maps, times or the game.",
        ],
        far: [4000, 8000, 80000],
    },
    "long-shot": {
        details: [
            "The app draws the circle from where the seekers were, takes the guess and tells right from wrong.",
            "Frozen: no questions, no transit and no work on other curses. On a vehicle, get off at the next stop and wait there.",
            "Walking around is fine, but go on from the spot where you were frozen.",
        ],
    },
    "mind-meld": {
        details: [
            "Count to three and say it at once, without any hint. Next, each says a new word halfway between the last two.",
            "No word twice. After each miss you wait {1/3/5|1/3/5} min.",
        ],
        tools: [{ type: "meld", minutes: [1, 3, 5] }],
    },
    "non-dominant-hand": {
        details: [
            "For all that belongs to the game: phone, tickets, doors, photos. Not where it would be unsafe.",
        ],
    },
    "okaihau-express": {
        details: [
            "All verses, without reading along. Take as many tries as you need.",
        ],
        tools: [{ type: "count", label: "Tries" }],
        link: { label: "Words of the song", url: EXPANSION_RULES },
    },
    "open-mind": { details: ["It holds until the end of the round."] },
    oracle: {
        details: [
            "Call the side before each flip. After a miss, wait {1/3/5|1/3/5} min and start again.",
        ],
        tools: [{ type: "coin" }],
    },
    "passenger-princess": {
        details: [
            "One person only, also with three or more seekers. Not for a seeker alone.",
            "They may talk, but say nothing which helps the game. They may help with other curses.",
            "The app is blocked on their phone until it is over.",
        ],
    },
    "plagued-word": {
        details: [
            "The circles are on the seekers' map, and the app warns before asking inside one.",
        ],
        far: [2000, 6000, 40000],
    },
    planespotter: { details: ["In the air or on the ground."], shots: 1 },
    pomologist: {
        details: [
            "As exact as its page on Wikipedia: a variety with its own page must be matched, else the kind is enough.",
        ],
        give: [text("fruit", "Fruit")],
        subject: "Photo of the fruit",
        needsSubject: true,
        shots: 1,
    },
    "pong-champion": {
        details: [
            "The cup is at most 15 cm wide, and the die must stay in it. No practice and no help from others, also not for the hiders.",
        ],
        give: [amount("metres", "Distance", "m")],
        tools: [
            {
                type: "retry",
                minutes: [1, 3, 5],
                label: "Throws",
                miss: "Missed",
            },
        ],
        shots: 1,
    },
    "post-office": {
        details: [
            "The hiders tell you their home address for it.",
            "Once the letter is posted, send the question in the app as well.",
        ],
        shots: 1,
    },
    prophet: {
        details: ["Put them back in any order. The seekers wait for nothing."],
    },
    "prosperous-home": {
        details: [WHOLE, "The app widens the zones on every map."],
    },
    queue: {
        details: [
            "Once nobody is in front of you, you are no longer in a queue. Several queues add up, but not the same one twice. At least two people are in it when you join.",
        ],
        tools: [{ type: "watch", minutes: [5, 5, 5], label: "In a queue" }],
        shots: 1,
    },
    quill: {
        details: [
            "One photo per letter of matching, measuring, radar, thermometer, photo or tentacles.",
            "Written by hand right on the thing: pen, brush, chalk or spray. Not printed, not by yourselves, and none twice.",
        ],
        tools: [{ type: "word" }],
    },
    rewind: {
        details: [
            "The place of the last question is marked on the seekers' map.",
        ],
    },
    runner: {
        details: [
            "Running: never both feet on the ground at once. To stand, keep both feet down for 5 seconds or longer.",
            WHOLE,
        ],
    },
    seabird: {
        details: ["Any water counts for the photo, if it is on the map.", OFF],
        shots: 1,
    },
    "seventh-seal": {
        details: ["The app adds the time hidden so far as a gain."],
    },
    shark: {
        details: [
            "Short stops for safety, such as at a red light, are fine. On a vehicle, keep to its rules.",
        ],
    },
    "shrewd-critic": {
        details: [
            "Choose by looks alone, then look up the rating. Without a pin or reviews, guess again at once and do not count it.",
            OFF,
        ],
        tools: [
            {
                type: "retry",
                minutes: [2, 5, 10],
                label: "Guesses",
                miss: "Wrong guess",
            },
        ],
        shots: 1,
    },
    sniper: {
        details: [
            "All seekers are in the picture of the hiders. The minute starts when curse and picture arrive.",
        ],
        subject: "Photo of the seekers",
        needsSubject: true,
        shots: 1,
    },
    soothsayer: {
        details: [
            "Choose your guess before each question; without one it counts as usual.",
            "Triple: draw and keep three times in a row, not all at once.",
        ],
    },
    strider: {
        details: [
            "On foot, walking or running. Each of you covers the whole distance, all together.",
        ],
        castWatch: { minutes: [30, 30, 30], label: "Time to walk" },
        give: [amount("metres", "Distance walked", "m")],
        tools: [{ type: "count", label: "Meters", value: "metres" }],
    },
    strongman: {
        details: [
            "Added up over all of you, done the same way as the hider's, such as on the knees.",
        ],
        castWatch: { minutes: [15, 15, 15], label: "Push-ups" },
        give: [amount("pushups", "Push-ups")],
        tools: [{ type: "count", label: "Push-ups", value: "pushups" }],
    },
    "tiny-home": {
        details: [
            "The hiders must be inside the smaller zone when they play it.",
        ],
    },
    trickster: {
        details: [
            "They need not lie. Only one of the three answers can be false.",
        ],
    },
    "untethered-spirit": { details: ["They stay inside their zone."] },
    void: {
        details: [
            "The app rolls for each question. From 5 on it is answered as usual.",
        ],
    },
    "zipped-lip": {
        details: [
            "Signs and sounds with a closed mouth are fine, words are not, also not written ones.",
            "You may talk to other people.",
        ],
    },

    /* Expert pack; what is not known is said so */
    "bermuda-triangle": {
        details: [
            "The app closes the other questions and lifts the curse with the first radar which hits.",
            "Each radar gives draw 2, keep 1, also for a miss.",
        ],
    },
    "rail-tycoon": {
        details: [
            "Count every stop with the doors open, up to the one where you get off. The hiders see the number.",
            "Get off, then tap done.",
        ],
        tools: [{ type: "count", label: "Stops" }],
    },
    rochambeau: {
        details: [
            "Play by call or message. One game between two stops, a draw counts as a try.",
            "Questions go on as usual. If the train ends here, get off and play on at once.",
        ],
        tools: [{ type: "count", label: "Games" }],
    },
    connoisseur: {
        details: ["The app adds the card to what the hiders draw."],
        give: [
            {
                id: "category",
                label: "Category",
                type: "choice",
                options: [
                    "Matching",
                    "Radar",
                    "Thermometer",
                    "Weather",
                    "Photo",
                ],
            },
        ],
        needsGive: true,
    },
    "thirsty-toad": {
        details: [
            "A fountain, a tap or a river all do. A bottle you brought does not.",
        ],
        whenAsking: "hold a hand under water while you ask.",
    },
    beholder: {
        details: ["The app counts it for the hiders."],
    },
    "snack-zone": {
        details: [
            "Say it at the same time, without any hint. After a miss, wait 15 min.",
        ],
        tools: [{ type: "meld", minutes: [15, 15, 15] }],
        shots: 1,
    },
    fortuna: {
        details: [
            "The app asks before each draw. Twice the cards means draw and keep both doubled; the wording of the card is not known for sure.",
        ],
    },
    gearhead: {
        details: [
            "All in one picture. Cars, vans, buses, lorries and motorbikes count, bicycles do not.",
        ],
        give: [amount("vehicles", "Motor vehicles in the photo")],
        needsGive: true,
        answer: [amount("vehicles", "Motor vehicles in your photo")],
        reach: "vehicles",
        subject: "Photo of the vehicles",
        needsSubject: true,
        shots: 1,
    },
    "william-tell": {
        details: [
            "Throw something soft, and away from other people. After a miss, wait 10 min.",
        ],
        tools: [
            {
                type: "retry",
                minutes: [10, 10, 10],
                label: "Throws",
                miss: "Missed",
            },
        ],
        shots: 1,
    },
    pocketwatch: {
        details: ["The app lowers the hiders' hand limit by one."],
    },
    sandman: {
        details: [
            "Take everything but time bonuses out of the deck of real cards.",
        ],
    },

    /* Luxembourg */
    "lux-1": {
        details: [
            "Three phrases from three people. Say all three from memory at the end.",
            "In transit, get off at the next stop first.",
        ],
        tools: [{ type: "list", items: ["Phrase 1", "Phrase 2", "Phrase 3"] }],
        shots: 1,
    },
    "lux-2": {
        details: ["No boarding until the 30 m are done."],
        shots: 1,
        noTransit: true,
    },
    "lux-3": {
        details: [
            "Three different kinds of item, one for each country. One photo each.",
        ],
        tools: [{ type: "list", items: ["Belgium", "France", "Germany"] }],
        shots: 3,
    },
    "lux-4": {
        details: ["At least three languages. English does not count."],
        tools: [{ type: "every", minutes: 5, label: "Next language" }],
    },
    "lux-5": {
        details: ["Chips, crisps, dumplings: anything made of potato."],
        shots: 1,
    },
    "lux-6": {
        details: ["Five different lions."],
        subject: "Photo of a lion",
        shots: 5,
    },
    "lux-7": {
        details: ["Hold it for the full 2 min, or start again."],
        tools: [{ type: "watch", minutes: [2, 2, 2], label: "Posing" }],
        shots: 1,
        noTransit: true,
    },
    "lux-8": {
        details: [
            "Make the legend up yourselves and tell it for a full minute.",
        ],
        tools: [{ type: "watch", minutes: [1, 1, 1], label: "Telling" }],
        shots: 1,
        noTransit: true,
    },
    "lux-9": {
        details: ["Up and down again with the same lift or funicular."],
        tools: [{ type: "list", items: ["One way", "Way back"] }],
        shots: 1,
        noTransit: true,
    },
    "lux-10": {
        details: ["Three different bridges, a hand in each photo."],
        shots: 3,
        noTransit: true,
    },
};

const NONE: CurseSpec = { details: [] };

export const specOf = (card: string | undefined) => SPECS[card ?? ""] ?? NONE;

const SIZES: GameSize[] = ["small", "medium", "large"];
export const forSize = <T>(values: [T, T, T], size: GameSize) =>
    values[SIZES.indexOf(size)];

/* Photos */

/** The words of Curse of the Quill, by what is set in `tools.word`. */
export const WORDS = [
    "Radar",
    "Photo",
    "Matching",
    "Measuring",
    "Tentacles",
    "Thermometer",
];

/** How many photos the seekers send; one if nothing is said. */
export const shotsWanted = (curse: Pick<Curse, "card" | "tools">) =>
    curse.card === "quill"
        ? WORDS[Number(curse.tools?.word ?? 0)].length
        : (specOf(curse.card).shots ?? 1);

/** What the seekers sent for a curse, oldest first; also from older apps. */
export const shotsOf = (
    curse: Pick<Curse, "donePhoto" | "shots">,
): PhotoRef[] => {
    const all = Object.values(curse.shots ?? {}).sort((a, b) => a.at - b.at);
    const old = curse.donePhoto;
    return old && !all.some((p) => p.id === old.id) ? [old, ...all] : all;
};

export interface CursePhoto {
    photo: PhotoRef;
    /** Name of the curse. */
    name: string;
    at: number;
}

/** The pictures of all curses of the round, newest first. */
export const cursePhotos = (curses: Curse[]) => {
    const newest = (list: CursePhoto[]) => list.sort((a, b) => b.at - a.at);
    return {
        /** What it was about, and what the seekers sent for it. */
        pictures: newest(
            curses.flatMap((c) => [
                ...(c.subject
                    ? [{ photo: c.subject, name: c.name, at: c.at }]
                    : []),
                ...shotsOf(c).map((photo) => ({
                    photo,
                    name: c.name,
                    at: c.shots?.[photo.id]?.at ?? c.doneAt ?? c.at,
                })),
            ]),
        ),
        /** Only the cards. */
        cards: newest(
            curses.flatMap((c) =>
                c.photo ? [{ photo: c.photo, name: c.name, at: c.at }] : [],
            ),
        ),
    };
};

/** "35 000 €", with a space for thousands. */
const withUnit = (value: string, unit?: string) => {
    if (!unit) return value;
    const [whole, rest] = value.split(".");
    const spaced = whole.replace(/\B(?=(\d{3})+$)/g, "\u202f");
    return `${rest ? `${spaced}.${rest}` : spaced} ${unit}`;
};

const filled = (
    fields: HandOver[] | undefined,
    values: Record<string, string> | undefined,
) =>
    (fields ?? []).flatMap((f) => {
        const value = values?.[f.id];
        return value ? [{ ...f, value: withUnit(value, f.unit) }] : [];
    });

/** "Height: 7 rocks", for what the hiders handed over. */
export const handedOver = (curse: Pick<Curse, "card" | "values">) =>
    filled(specOf(curse.card).give, curse.values);

/** The same for what the seekers wrote in return. */
export const answered = (curse: Pick<Curse, "card" | "answers">) =>
    filled(specOf(curse.card).answer, curse.answers);

/** Why the seekers' answer does not do; null when it does. */
export const answerProblem = (
    { card, values }: Pick<Curse, "card" | "values">,
    answers: Record<string, string> = {},
) => {
    const { answer, beat, reach } = specOf(card);
    const empty = answer?.find((f) => !(Number(answers[f.id]) > 0));
    if (empty) return `Enter it first: ${empty.label.toLowerCase()}.`;
    if (reach && Number(answers[reach]) < Number(values?.[reach] ?? 0)) {
        return `You need at least ${values![reach]}.`;
    }
    if (!beat || !values?.[beat]) return null;
    return Number(answers[beat]) > Number(values[beat])
        ? null
        : "Your car must cost more than theirs.";
};
