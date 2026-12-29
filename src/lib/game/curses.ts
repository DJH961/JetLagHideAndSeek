/**
 * The curses of the base game and the expansion in our own short words, and
 * what can happen to one which was played. Records `q:curse-<id>`; `q:hold` of
 * older app versions counts as a curse too.
 */
import { persistentAtom } from "@nanostores/persistent";
import * as turf from "@turf/turf";
import { atom, computed } from "nanostores";

import { edition, type GameSize } from "@/lib/edition";
import { hider } from "@/lib/hider";
import { gameEvent } from "@/lib/share/gameEvents";
import { room } from "@/lib/share/roomSession";

import { countedBy, isSpent, type Roll, rollsFor } from "./curseEffects";
import {
    asks,
    gameClock,
    gameNow,
    putCurse,
    records,
    replies,
    writeRecords,
} from "./ledger";
import {
    type Curse,
    type CurseDeck,
    type CurseNext,
    endOf,
    type GameClock,
    type Hold,
    isActive,
    isBeforeRound,
    isRevealed,
    type Penalty,
    type PhotoRef,
    type Travel,
} from "./model";
import { MINUTE } from "./rules";

type BySize = [small: number, medium: number, large: number];

export interface CurseCard {
    id: string;
    name: string;
    set: "base" | "expansion" | "expert" | "luxembourg";
    /** As printed on the card. */
    number?: string;
    /** Made for the city, not for the whole country. */
    city?: boolean;
    /** `{a/b/c|d/e/f}`: metric and miles, each for small, medium and large. */
    task: string;
    /** What the hiders pay to play it. */
    cost: string;
    blocks: boolean;
    /** Which questions it stops when it does not stop all. */
    stops?: string;
    /** It ends by itself after so long. */
    minutes?: BySize;
    failMinutes?: BySize;
    /** By time, when the seekers are done, or when the hiders lift it. */
    ends: "time" | "done" | "lifted";
    /** What stays in force once the task which blocks is done. */
    carry?: boolean;
    /** What the app itself changes while it lasts. */
    zoneFactor?: number;
    bonusFactor?: number;
    notInEndgame?: boolean;
    /** About the next so many questions. */
    questions?: number;
}

type More = Partial<
    Pick<
        CurseCard,
        | "stops"
        | "minutes"
        | "failMinutes"
        | "ends"
        | "carry"
        | "zoneFactor"
        | "bonusFactor"
        | "notInEndgame"
        | "questions"
        | "city"
    >
>;

const card =
    (set: CurseCard["set"]) =>
    (
        name: string,
        cost: string,
        blocks: boolean,
        task: string,
        { ends, ...more }: More = {},
    ): CurseCard => ({
        id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        name,
        set,
        cost,
        blocks,
        task,
        ends: ends ?? (more.minutes ? "time" : "done"),
        ...more,
    });

const base = card("base");
const extra = card("expansion");
const expert = card("expert");
const printed = card("luxembourg");
/** The group's own cards for Luxembourg, in the order of their numbers. */
const LUXEMBOURG: CurseCard[] = [
    printed(
        "Moien",
        "Discard 1 card",
        true,
        "Get three different strangers to teach you how to say something new in Luxembourgish. A non-Luxembourgish member of the team must repeat all three phrases from memory. You must get off your current transport if you are in transit.",
    ),
    printed(
        "Echternach Hop",
        "Discard a time bonus",
        true,
        "Holding a tissue or scarf between you, hop 30 metres in the style of the Echternach dancing procession. A solo seeker holds it in both hands. You cannot board transport until this curse is completed.",
    ),
    printed(
        "Three Borders",
        "Discard 2 cards",
        true,
        "Find something connected to each neighbour: Belgium, France and Germany. A number plate, product label or flag counts, but each must be a different kind of item.",
    ),
    printed(
        "Polyglot",
        "Discard 1 card",
        false,
        "For 30 minutes, speak to each other only in German or in another non-English language, with a minimum of three different languages spoken, switching language every 5 minutes.",
        { minutes: [30, 30, 30] },
    ),
    printed(
        "Gromperekichelchen",
        "Discard 1 card",
        true,
        "Find a potato product, and each eat or share a bite.",
    ),
    printed(
        "Red Lion",
        "Take a picture of a lion",
        true,
        "Photograph 5 different lions: statues, logos, crests or signs.",
    ),
    printed(
        "Gëlle Fra",
        "Discard a power-up",
        true,
        "One seeker poses as the Golden Lady, arms outstretched with an improvised wreath, for 2 full minutes. No transport until this curse is cleared.",
        { city: true },
    ),
    printed(
        "Melusina",
        "Seekers must be within 200 m of the Alzette or Pétrusse",
        true,
        "Get a photo with the Alzette or Pétrusse and tell an original 1-minute mermaid legend. No transport until this curse is cleared.",
        { city: true },
    ),
    printed(
        "Upper and Lower Town",
        "Discard 2 cards",
        true,
        "Change altitude by using a public lift or the funicular, then return the same way. No other transport until this curse is cleared.",
        { city: true },
    ),
    printed(
        "Bridge Collector",
        "Discard two 5-minute time bonuses",
        true,
        'Photograph 3 different bridges or viaducts, each with a seeker\'s hand "holding it up". No transport until this curse is cleared.',
        { city: true },
    ),
].map((c, i) => ({ ...c, id: `lux-${i + 1}`, number: String(i + 1) }));

const lifted = { ends: "lifted" } as const;
const flat = (n: number): BySize => [n, n, n];
const HALF: BySize = [30, 45, 60];

/**
 * The curses of the expert pack which could be read so far, for expert mode.
 * To add one: a line here, and what helps with it in `curseSpecs.ts`. Numbers
 * are those of the show, a large game; others for small and medium games are
 * not known.
 */
const EXPERT: CurseCard[] = [
    expert(
        "Bermuda Triangle",
        "Any radar may be repeated, and a miss gives you nothing extra",
        false,
        "You may only ask photo and radar questions until a radar hits. Any radar may be asked as often as you like.",
        { ...lifted, stops: "Only photo and radar" },
    ),
    expert(
        "Rail Tycoon",
        "Discard 1 random card",
        false,
        "The hiders draw and keep a card for every station you stop at until you next get off.",
    ),
    expert(
        "Rochambeau",
        "Discard at least 30 minutes of time bonuses",
        false,
        "Do not get off your train until you beat the hiders at rock paper scissors. One game between two stops.",
    ),
    expert(
        "Connoisseur",
        "Discard a card",
        false,
        "For the rest of the round the hiders draw one card more, not keep, for the category they name.",
        lifted,
    ),
    expert(
        "Thirsty Toad",
        "Discard 2 curses",
        false,
        "For the rest of the round, hold a hand under water whenever you ask. Water you carry with you does not count.",
        lifted,
    ),
    expert(
        "Beholder",
        "No reward for photo questions from now on",
        false,
        "For the rest of the round the hiders keep one card more for every question but photos. Photos give them none.",
        lifted,
    ),
    expert(
        "Snack Zone",
        "Eat a snack made in this country",
        true,
        "Get a snack made in this country. Without agreeing first, each describes it with one word until it is the same word. One try every 15 min, no word twice.",
    ),
    expert(
        "Fortuna",
        "Discard 1 random card",
        false,
        "For the rest of the round the hiders may roll a die before they draw: 4 to 6 gives twice the cards, 1 to 3 none.",
        lifted,
    ),
    expert(
        "Gearhead",
        "Photo of motor vehicles in your zone",
        true,
        "Photograph at least as many motor vehicles in one picture as the hiders did.",
    ),
    expert(
        "William Tell",
        "Take a bite of an apple",
        true,
        "Knock an apple off a partner's head from {3 m|10 feet} away. One try every 10 min.",
    ),
    expert(
        "Pocketwatch",
        "You can hold one card less",
        false,
        "For the rest of the round the hiders may keep all time bonuses they draw, as if they were one card.",
        lifted,
    ),
    expert(
        "Sandman",
        "Discard all but time bonuses",
        false,
        "For the rest of the round there are only time bonuses in the hiders' deck.",
        lifted,
    ),
];

export const CURSES: CurseCard[] = [
    base(
        "Luxury Car",
        "Photo of a car",
        true,
        "Photograph a car which is worth more than theirs.",
    ),
    base(
        "Bridge Troll",
        "Seekers at least {2/10/50 km|1/5/30 miles} from you",
        true,
        "Ask your next question from under a bridge.",
    ),
    base(
        "Drained Brain",
        "Discard your hand",
        false,
        "Three questions of different categories, picked by the hiders, are banned for the rest of the round.",
        { ...lifted, stops: "3 questions banned" },
    ),
    base(
        "Water Weight",
        "Seekers within 300 m of water",
        true,
        "Get 2 litres of liquid for each seeker, then keep carrying it.",
        { failMinutes: [30, 30, 60], carry: true },
    ),
    base(
        "Zoologist",
        "Photo of a wild animal",
        true,
        "Photograph a wild animal of the same class: bird, mammal, fish, reptile, amphibian or bug.",
    ),
    base(
        "Egg Partner",
        "Discard 2 cards",
        true,
        "Get an egg, then keep it whole and with you until you find the hiders.",
        { failMinutes: HALF, carry: true, notInEndgame: true },
    ),
    base(
        "Jammed Door",
        "Discard 2 cards",
        false,
        "Roll 7 or more with two dice before going through any door into a building or vehicle. After a miss, wait {5/10/15|5/10/15} min before trying it again.",
        { minutes: [30, 60, 180] },
    ),
    base(
        "Spotty Memory",
        "Discard a time bonus",
        false,
        "One random question category is off at all times. A new one is drawn after each question.",
        { ...lifted, stops: "One category off" },
    ),
    base(
        "Bird Guide",
        "Film a bird",
        true,
        "Film a bird for at least as long as the hiders did.",
    ),
    base(
        "Unguided Tourist",
        "Seekers are outside",
        true,
        "Find what is in the street view picture in real life, without the internet, and send a photo. No transit until then.",
    ),
    base(
        "Ransom Note",
        "Make the words ransom note from cut out letters",
        true,
        "Make your next question from words and letters cut out of printed paper, at least 5 words.",
    ),
    base(
        "Mediocre Travel Agent",
        "A place farther from you than they are now",
        true,
        "Go to the place the hiders name, stay {5/5/10|5/5/10} min, send 3 photos of your holiday and bring them a souvenir.",
        { failMinutes: HALF, carry: true },
    ),
    base(
        "Impressionable Consumer",
        "Their next question is free",
        true,
        "Enter a place or buy a product you saw advertised out in the world, at least 30 m away from it.",
    ),
    base(
        "U-Turn",
        "Their next stop is farther away",
        false,
        "Get off at the next station, if another service leaves from there within {30/30/60|30/30/60} min.",
    ),
    base(
        "Cairn",
        "Build a rock tower",
        true,
        "Build a tower of as many rocks as the hiders did.",
    ),
    base(
        "Distant Cuisine",
        "You are at the restaurant",
        true,
        "Visit a restaurant serving food from a country at least as far away.",
    ),
    base(
        "Lemon Phylactery",
        "Discard a powerup",
        true,
        "Each seeker gets a lemon and wears it on the clothes or skin from then on.",
        { failMinutes: HALF, carry: true, notInEndgame: true },
    ),
    base(
        "Gambler's Feet",
        "Roll a die, even does nothing",
        false,
        "Roll a die before you walk and take only that many steps.",
        { minutes: [20, 40, 60] },
    ),
    base(
        "Hidden Hangman",
        "Discard 2 cards",
        true,
        "Beat the hiders at hangman before you ask or board anything new. Wait 10 min after a loss.",
    ),
    base(
        "Endless Tumble",
        "Roll a die, 5 or 6 does nothing",
        true,
        "Roll a die at least 30 m in one throw so that it shows 5 or 6.",
        { failMinutes: [10, 20, 30] },
    ),
    base(
        "Right Turn",
        "Discard a card",
        false,
        "Turn only right at street crossings. Turn round only in a dead end.",
        { minutes: [20, 40, 60] },
    ),
    base(
        "Urban Explorer",
        "Discard 2 cards",
        false,
        "No questions while on transit or in a station, for the rest of the round.",
        { ...lifted, stops: "Not on transit" },
    ),
    base(
        "Overflowing Chalice",
        "Discard a card",
        false,
        "The hiders draw one card more for your next 3 questions.",
        { ...lifted, questions: 3 },
    ),
    base(
        "Labyrinth",
        "Draw a maze in {10/20/30|10/20/30} min",
        true,
        "Solve the maze of the hiders.",
    ),

    ...EXPERT,

    extra(
        "Anonymous Benefactor",
        "Donate money the same way",
        true,
        "Leave 1 € in public and wait until a stranger takes it.",
    ),
    extra(
        "Archaeologist",
        "Photo of a building",
        true,
        "Find a building from the same century or older.",
    ),
    extra(
        "Bargain Hunter",
        "Photo of a price tag",
        true,
        "Find a discount at least as big in percent.",
    ),
    extra(
        "Blind Wanderer",
        "Seekers at least {4/12/30 km|2/6/20 miles} from you",
        true,
        "Move {2/5/15 km|1/3/10 miles} before your next question.",
    ),
    extra(
        "Chasm",
        "Discard a Randomize",
        false,
        "For your next 3 questions a die roll of 1 to 4 randomizes it.",
        { ...lifted, questions: 3 },
    ),
    extra(
        "Clone",
        "Find a stranger",
        true,
        "Find a stranger who matches what the hiders name, such as hat or bag.",
    ),
    extra(
        "Curious Explorer",
        "Seekers off transit, within 1 km of a museum open for another hour",
        true,
        "Spend {10/20/30|10/20/30} minutes in a museum.",
    ),
    extra(
        "Data Leak",
        "Discard {4/6/10|4/6/10} minutes of time bonuses",
        false,
        "Report route and destination every time you board, and stick to it.",
        lifted,
    ),
    extra(
        "Divine Blessing",
        "Discard 3 curses",
        false,
        "The hiders keep all cards they draw.",
        lifted,
    ),
    extra(
        "Empty Mind",
        "No more draws this round",
        false,
        "The hiders pick 3 cards and play them at once.",
        lifted,
    ),
    extra(
        "Express Route",
        "Discard {10/15/20|10/15/20} minutes of time bonuses",
        false,
        "Do not get off transit, except at the end of the line.",
        { minutes: [10, 20, 30] },
    ),
    extra(
        "Featherless Flight",
        "Fly a paper plane",
        true,
        "Make a paper plane which flies as far as the one of the hiders.",
    ),
    extra(
        "5-Minute King",
        "Discard two 5 minute bonuses",
        false,
        "All 5 minute bonuses leave the deck.",
        lifted,
    ),
    extra(
        "Freewheeler",
        "Seekers at least {4/8/80 km|2/5/50 miles} from you",
        false,
        "Ask your next 3 questions on moving transit.",
        { ...lifted, questions: 3 },
    ),
    extra(
        "Gilded Inquiry",
        "Their next question is free",
        false,
        "One secret question is vetoed by itself and the hiders keep 3 cards for it.",
        lifted,
    ),
    extra(
        "Grass-Toucher",
        "Play it 75 m from any street",
        true,
        "Ask your next question at least 75 m from any named street.",
    ),
    extra(
        "Hide-and-Seek-Ception",
        "Seekers off transit, 300 m from any station",
        true,
        "One seeker hides 300 m away and the others find them.",
    ),
    extra(
        "Impenetrable Fog",
        "Roll a die, odd does nothing",
        false,
        "Roll a die at every crossing to choose your way.",
        { minutes: flat(60) },
    ),
    extra(
        "Landline",
        "Seekers at least {4/8/80 km|2/5/50 miles} from you",
        false,
        "Use phones for the game only while they charge from a wall socket.",
        { minutes: flat(120) },
    ),
    extra(
        "Long Shot",
        "Seekers within {3/8/80 km|2/5/50 miles} of you",
        true,
        "Guess the station of the hiders before the time is up. A wrong or missing guess freezes you where you are.",
    ),
    extra(
        "Mind Meld",
        "Discard a card",
        true,
        "Two seekers say a word at once until it is the same one. After a miss, wait {1/3/5|1/3/5} min.",
    ),
    extra(
        "Non-Dominant Hand",
        "Discard a card",
        false,
        "Do not use your main hand for game tasks.",
        { minutes: HALF },
    ),
    extra(
        "Okaihau Express",
        "Discard 3 time bonuses",
        true,
        "Film yourselves singing the song from memory.",
    ),
    extra(
        "Open Mind",
        "Discard your hand",
        false,
        "The hiders have no hand limit.",
        lifted,
    ),
    extra(
        "Oracle",
        "Discard 2 cards",
        true,
        "Call a coin flip right 3 times in a row.",
    ),
    extra(
        "Passenger Princess",
        "Discard 2 cards",
        false,
        "One seeker, chosen by the hiders, may not carry things, research, read maps or discuss the game.",
        { minutes: HALF },
    ),
    extra(
        "Plagued Word",
        "Seekers at least {2/6/40 km|1/3/25 miles} from you",
        false,
        "Each question closes a circle around it for asking again.",
        { minutes: [60, 60, 120] },
    ),
    extra(
        "Planespotter",
        "Seekers within 15 km of a commercial airport",
        true,
        "Photograph an airplane and send it.",
    ),
    extra(
        "Pomologist",
        "Photo of a fruit",
        true,
        "Find the same kind of fruit.",
    ),
    extra(
        "Pong Champion",
        "Throw a die into a cup, 3 tries",
        true,
        "Throw a die into a cup from the same distance. After a miss, wait {1/3/5|1/3/5} min.",
    ),
    extra(
        "Post Office",
        "Seekers within 1 km of a post office open for the next hour",
        true,
        "Send your next question by post to the hiders.",
    ),
    extra(
        "Prophet",
        "Discard 2 cards",
        false,
        "The hiders reorder the top 10 cards.",
        { minutes: flat(2) },
    ),
    extra(
        "Prosperous Home",
        "Discard {10/15/20|10/15/20} minutes of time bonuses",
        false,
        "The hiding zone grows by half.",
        { ...lifted, zoneFactor: 1.5 },
    ),
    extra(
        "Queue",
        "You are in a queue",
        true,
        "Wait 5 minutes in real queues.",
    ),
    extra(
        "Quill",
        "Seekers at least 150 m from any station",
        true,
        "Spell your next category with photos of handwritten letters.",
    ),
    extra(
        "Rewind",
        "Last question was in the endgame",
        true,
        "Ask your next question from the spot of the last one.",
    ),
    extra(
        "Runner",
        "Discard {4/6/10|4/6/10} minutes of time bonuses",
        false,
        "Only run or stand still.",
        { minutes: HALF },
    ),
    extra(
        "Seabird",
        "Seekers off transit, within 1 km of natural water",
        true,
        "Photograph a bird within 3 m of water. It also ends by itself.",
        { minutes: HALF, ends: "done" },
    ),
    extra(
        "Seventh Seal",
        "Discard 6 curses",
        false,
        "The hiding time so far counts twice.",
        { minutes: flat(2) },
    ),
    extra("Shark", "Discard a powerup", false, "Do not stop walking.", {
        minutes: HALF,
    }),
    extra(
        "Shrewd Critic",
        "Seekers off transit, within 150 m of a place rated 4.3",
        true,
        "Visit a place rated 4.3 or better, chosen without internet. After a miss, wait {2/5/10|2/5/10} min.",
    ),
    extra(
        "Sniper",
        "Photo of the seekers",
        false,
        "You have 60 seconds to photograph the hiders and end the round. Else they draw and keep 5 cards and have no hand limit any more.",
        { minutes: flat(1) },
    ),
    extra(
        "Soothsayer",
        "Discard a curse",
        false,
        "For the rest of the round, the hiders may guess your next question each time: triple reward or none.",
        lifted,
    ),
    extra(
        "Strider",
        "Walk for 30 minutes",
        true,
        "All of you cover on foot the distance the hiders walked in 30 min.",
    ),
    extra(
        "Strongman",
        "Do push-ups for up to 15 min",
        true,
        "Together, do as many push-ups as one hider did.",
    ),
    extra(
        "Tiny Home",
        "Your zone is halved",
        false,
        "Time bonuses of the hiders are worth half as much again. Not in the endgame.",
        { ...lifted, zoneFactor: 0.5, bonusFactor: 1.5, notInEndgame: true },
    ),
    extra(
        "Trickster",
        "Discard a curse",
        false,
        "The hiders may lie on one of the next 3 questions.",
        { ...lifted, questions: 3 },
    ),
    extra(
        "Untethered Spirit",
        "Reverse the tracker",
        false,
        "The hiders may move inside their zone during the endgame.",
        lifted,
    ),
    extra(
        "Void",
        "Discard a Veto",
        false,
        "For your next 3 questions a die roll of 1 to 4 vetoes it.",
        { ...lifted, questions: 3 },
    ),
    extra(
        "Zipped Lip",
        "Discard a powerup",
        false,
        "No talking or writing to each other.",
        { minutes: [10, 20, 30] },
    ),
    ...LUXEMBOURG,
];

export const curseCard = (id: string | undefined) =>
    id === undefined ? undefined : CURSES.find((c) => c.id === id);

const SIZES: GameSize[] = ["small", "medium", "large"];

export const bySize = (values: BySize | undefined, size: GameSize) =>
    values?.[SIZES.indexOf(size)];

export const taskText = (task: string, size: GameSize) =>
    task.replace(/\{([^|]+)\|([^}]+)\}/g, (_, metric, imperial) =>
        String(edition.get() === "imperial" ? imperial : metric).replace(
            /[\d.]+\/[\d.]+\/[\d.]+/,
            (list) => list.split("/")[SIZES.indexOf(size)],
        ),
    );

/** Whether a spot is farther from the station than the zone reaches. */
export const outsideZone = (
    station: { lat: number; lng: number },
    spot: { lat: number; lng: number },
    radius: number,
    unit: turf.Units,
) =>
    turf.distance([station.lng, station.lat], [spot.lng, spot.lat], {
        units: unit,
    }) > radius;

/* Numbered cards */

export type DeckCard = CurseDeck["cards"][number];

const plain = (text: string) =>
    text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

export const curseNamed = (name: string) =>
    CURSES.find((c) => plain(c.name) === plain(name));

/** A numbered card as played now; a known curse fills what is left out. */
export const deckDraft = (entry: DeckCard, size: GameSize): CurseDraft => {
    const known = curseCard(entry.card);
    return {
        card: entry.card,
        number: entry.number,
        name: entry.name,
        task: entry.task || (known ? taskText(known.task, size) : ""),
        minutes: entry.minutes ?? bySize(known?.minutes, size) ?? null,
        blocks: entry.blocks ?? known?.blocks ?? false,
        failMinutes: bySize(known?.failMinutes, size),
    };
};

export const DECK_COLUMNS = [
    "number",
    "name",
    "what to do",
    "minutes",
    "blocks questions",
] as const;

const HEADERS = [
    ["number", "no", "nr", "nummer", "card"],
    ["name", "curse"],
    ["whattodo", "task", "todo", "description", "text"],
    ["minutes", "min", "time", "minuten"],
    ["blocksquestions", "blocks", "block", "blocking"],
];

const YES = ["yes", "y", "true", "1", "x", "ja", "j"];
const NO = ["no", "n", "false", "0", "nein"];

/** UTF-8 with or without BOM, else as Windows writes it. */
export const decodeDeckFile = (bytes: ArrayBuffer | Uint8Array) => {
    try {
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
        return new TextDecoder("windows-1252").decode(bytes);
    }
};

const separatorOf = (text: string) => {
    const first = text.split(/\r?\n/).find((line) => line.trim()) ?? "";
    const outside = first.replace(/"[^"]*"/g, "");
    const count = (mark: string) => outside.split(mark).length;
    return [";", "\t"].reduce((a, b) => (count(b) > count(a) ? b : a), ",");
};

/** Rows of cells, each with the line it starts on; empty lines are left out. */
const rowsOf = (text: string) => {
    const separator = separatorOf(text);
    const rows: { line: number; cells: string[] }[] = [];
    let cells: string[] = [];
    let cell = "";
    let quoted = false;
    let line = 1;
    let start = 1;
    const endCell = () => {
        cells.push(cell.trim());
        cell = "";
    };
    const endRow = () => {
        endCell();
        if (cells.some(Boolean)) rows.push({ line: start, cells });
        cells = [];
    };
    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (char === "\n") line++;
        if (quoted) {
            if (char !== '"') cell += char;
            else if (text[i + 1] === '"') cell += text[++i];
            else quoted = false;
        } else if (char === '"' && !cell.trim()) quoted = true;
        else if (char === separator) endCell();
        else if (char === "\n") {
            endRow();
            start = line;
        } else if (char !== "\r") cell += char;
    }
    endRow();
    return rows;
};

export const cleanNumber = (text: string) =>
    text.trim().replace(/^(no\.?|nr\.?|#)\s*/i, "");

export const parseDeck = (text: string) => {
    const rows = rowsOf(text.replace(/^\uFEFF/, ""));
    const columnOf = (title: string) =>
        HEADERS.findIndex((names) => names.includes(plain(title)));
    const found = rows[0]?.cells.map(columnOf) ?? [];
    const header = found.filter((column) => column >= 0).length >= 2;
    const order = header ? found : [0, 1, 2, 3, 4];
    const cards: DeckCard[] = [];
    const problems: string[] = [];
    const usedOn = new Map<string, number>();
    for (const { line, cells } of rows.slice(header ? 1 : 0)) {
        const problem = (what: string) =>
            problems.push(`Line ${line}: ${what}`);
        const get = (column: number) => cells[order.indexOf(column)] ?? "";
        const number = cleanNumber(get(0));
        const name = get(1);
        const minutesText = get(3).replace(/\s*min.*$/i, "");
        const minutes = Number(minutesText.replace(",", "."));
        const blocksText = get(4).toLowerCase();
        if (!header && cells.slice(5).some(Boolean)) {
            problem("too many columns, put quotes around the text");
        } else if (!number) problem("no number");
        else if (!name) problem("no name");
        else if (usedOn.has(number)) {
            problem(
                `number ${number} is already on line ${usedOn.get(number)}`,
            );
        } else if (minutesText && !(minutes > 0)) {
            problem("minutes must be a number");
        } else if (blocksText && ![...YES, ...NO].includes(blocksText)) {
            problem("blocks questions must be yes or no");
        } else {
            usedOn.set(number, line);
            const known = curseNamed(name);
            cards.push({
                number,
                name: known?.name ?? name,
                task: get(2),
                ...(minutesText && { minutes }),
                ...(blocksText && { blocks: YES.includes(blocksText) }),
                ...(known && { card: known.id }),
            });
        }
    }
    return { cards, problems };
};

const csvCell = (text: string) =>
    /[",;\t\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;

/** With a BOM, so that spreadsheets read umlauts. */
export const deckCsv = (cards: DeckCard[]) =>
    "\uFEFF" +
    [
        DECK_COLUMNS.join(","),
        ...cards.map((c) =>
            [
                c.number,
                c.name,
                c.task,
                String(c.minutes ?? ""),
                c.blocks === undefined ? "" : c.blocks ? "yes" : "no",
            ]
                .map(csvCell)
                .join(","),
        ),
    ].join("\r\n") +
    "\r\n";

export const DECK_TEMPLATE: DeckCard[] = [
    { number: "1", name: "Right Turn", task: "" },
    { number: "2", name: "Dance", task: "Film a dance", blocks: true },
    { number: "3", name: "Silence", task: "No talking", minutes: 10 },
];

export const saveDeck = (cards: DeckCard[], by: string) =>
    writeRecords(
        {
            "q:deck": cards.length
                ? ({
                      cards,
                      by,
                      at: Math.round(gameNow()),
                  } satisfies CurseDeck)
                : null,
        },
        { soon: true },
    );

/* What was played */

export interface CurseDraft {
    card?: string;
    name: string;
    task: string;
    /** Null: until lifted. */
    minutes: number | null;
    blocks: boolean;
    failMinutes?: number;
    /** Subjects which may not be asked while it is on. */
    banned?: string[];
    /** As on a numbered card. */
    number?: string;
    photo?: PhotoRef;
    values?: Curse["values"];
    subject?: PhotoRef;
    passenger?: Curse["passenger"];
    place?: Curse["place"];
    despite?: Curse["despite"];
    shot?: Curse["shot"];
    info?: Curse["info"];
}

export const draftOf = (found: CurseCard, size: GameSize): CurseDraft => ({
    card: found.id,
    ...(found.number && { number: found.number }),
    name: found.name,
    task: taskText(found.task, size),
    minutes: bySize(found.minutes, size) ?? null,
    blocks: found.blocks,
    failMinutes: bySize(found.failMinutes, size),
});

/** Own curses kept on this phone. */
export const ownCurses = persistentAtom<CurseDraft[]>("ownCurses", [], {
    encode: JSON.stringify,
    decode: JSON.parse,
});

export const saveOwnCurse = (draft: CurseDraft) =>
    ownCurses.set([
        ...ownCurses.get().filter((c) => c.name !== draft.name),
        draft,
    ]);

export const removeOwnCurse = (name: string) =>
    ownCurses.set(ownCurses.get().filter((c) => c.name !== name));

const HOLD_ID = "hold";

/** Every curse which was not lifted, oldest first; some may have run out. */
export const unlifted = (all: Record<string, unknown>): Curse[] => {
    const old = all["q:hold"] as Hold | undefined;
    return Object.keys(all)
        .filter((key) => key.startsWith("q:curse-"))
        .map((key) => all[key] as Curse)
        .concat(
            old
                ? {
                      id: HOLD_ID,
                      name: old.label,
                      task: "",
                      at: old.from,
                      until: old.until,
                      blocks: true,
                  }
                : [],
        )
        .filter((curse) => curse.liftedAt === undefined)
        .sort((a, b) => a.at - b.at);
};

export const openCurses = computed(records, unlifted);

/** With the planned rests, which are in no record. */
const pauses = () => gameClock.get()?.pauses;

export const activeCurses = (now = gameNow()) =>
    unlifted(records.get()).filter(
        (curse) => isActive(curse, now, pauses()) && !isSpent(curse),
    );

const find = (id: string) =>
    records.get()[`q:curse-${id}`] as Curse | undefined;

const put = (curse: Curse) =>
    writeRecords({ [`q:curse-${curse.id}`]: curse }, { soon: true });

/** A draft as the curse it will be, but for its times. */
const curseOf = ({ task, name, ...rest }: CurseDraft): CurseNext["curse"] => {
    const draft: Omit<CurseDraft, "task" | "name" | "minutes"> & {
        minutes?: number | null;
    } = { ...rest };
    delete draft.minutes;
    const id = `${Math.round(gameNow()).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const known = curseCard(draft.card);
    return {
        ...draft,
        questions: known?.questions,
        zoneFactor: known?.zoneFactor,
        bonusFactor: known?.bonusFactor,
        id,
        name:
            name.trim() ||
            (draft.card === "seventh-seal" ? "Seventh Seal" : "Curse"),
        task: task.trim(),
    };
};

export const play = (draft: CurseDraft) => {
    const curse = curseOf(draft);
    putCurse(curse, draft.minutes, Math.round(gameNow()));
    return curse.id;
};

/** The question whose answer the seekers have not seen; null when none. */
export const openQuestion = (now = gameNow()) => {
    const clock = gameClock.get();
    return (
        asks.get().find(
            (a) =>
                !isBeforeRound(a, clock) &&
                !isRevealed(
                    replies.get().find((r) => r.key === a.key),
                    now,
                ),
        ) ?? null
    );
};

/** Plays it once the answer to question `after` is shown; one can wait. */
export const playAfter = (draft: CurseDraft, after: number) => {
    // Where the seekers are then is not known yet
    const curse = curseOf({ ...draft, info: undefined });
    writeRecords(
        {
            "q:cursenext": {
                after,
                curse: { ...curse, after },
                minutes: draft.minutes,
                by: room.get()?.name ?? "",
                at: Math.round(gameNow()),
            } satisfies CurseNext,
        },
        { soon: true },
    );
    return curse.id;
};

export const cancelNext = () =>
    writeRecords({ "q:cursenext": null }, { soon: true });

/** When the question it waited for is gone: play it now. */
export const playNow = ({ curse, minutes }: CurseNext) => {
    putCurse(curse, minutes, Math.round(gameNow()));
    cancelNext();
};

/** The photo of the card, sent after the curse. */
export const addProof = (id: string, photo: PhotoRef) => {
    const curse = find(id);
    if (curse) put({ ...curse, photo });
};

/** What the curse is about, sent after it. */
export const addSubject = (id: string, subject: PhotoRef) => {
    const curse = find(id);
    if (curse) put({ ...curse, subject });
};

/** Changes where dice, clocks and lists of a curse stand, on every phone. */
export const setTools = (
    id: string,
    tools: Record<string, number | string | undefined>,
) => {
    const curse = find(id);
    if (!curse || curse.liftedAt !== undefined) return;
    put({ ...curse, tools: { ...curse.tools, ...tools } as Curse["tools"] });
};

export const addShot = (id: string, photo: PhotoRef) => {
    const curse = find(id);
    if (!curse || curse.shots?.[photo.id]) return;
    const { id: name, key, width, height } = photo;
    const shot = { id: name, key, width, height, at: Math.round(gameNow()) };
    put({ ...curse, shots: { ...curse.shots, [name]: shot } });
};

export const removeShot = (id: string, photo: string) => {
    const curse = find(id);
    if (!curse) return;
    const shots = { ...curse.shots };
    delete shots[photo];
    put({
        ...curse,
        shots,
        ...(curse.donePhoto?.id === photo && { donePhoto: undefined }),
    });
};

/** What the seekers write down in return, such as their price. */
export const setAnswers = (id: string, answers: Record<string, string>) => {
    const curse = find(id);
    if (curse) put({ ...curse, answers: { ...curse.answers, ...answers } });
};

/** For `longShot.ts`: what else becomes of a curse. */
export const changeCurse = (id: string, change: Partial<Curse>) => {
    const curse = find(id);
    if (curse) put({ ...curse, ...change });
};

/** Whether the seekers can say they are done. */
export const canBeDone = (curse: Curse) => {
    if (curse.id === HOLD_ID) return false;
    const found = curseCard(curse.card);
    // Done already, the rest is carried
    if (found?.carry && curse.freedAt !== undefined) return false;
    // The guess decides
    if (curse.shot) return false;
    if (found?.ends === "done") return true;
    // Of one's own, a time limit is only the latest end of a task
    if (!found && curse.blocks) return true;
    // Cards the hiders lift last for the round, unless they block
    return curse.until === null && (found?.ends !== "lifted" || curse.blocks);
};

/**
 * On for the rest of the round with nothing to do, wait for or count, such as
 * Prosperous Home: good to know, but no reason to warn all the time.
 */
export const isLasting = (curse: Curse) =>
    curse.until === null &&
    !curse.blocks &&
    curse.questions === undefined &&
    !curse.doneAt &&
    !canBeDone(curse);

/**
 * What the line at the top says. The time which runs out first always shows,
 * however many other curses there are.
 */
export const curseLineOf = (list: Curse[], pauses?: GameClock["pauses"]) => {
    const lasting = list.filter(isLasting);
    const urgent = list.filter((c) => !isLasting(c));
    const timed = urgent
        .filter((c) => c.until !== null)
        .sort((a, b) => endOf(a, pauses) - endOf(b, pauses))[0];
    return {
        lasting,
        urgent,
        /** Shown by name; none if several are on and none has a time. */
        lead: timed ?? (urgent.length === 1 ? urgent[0] : undefined),
    };
};

export const markDone = (id: string) => {
    const curse = find(id);
    if (!curse || curse.liftedAt !== undefined) return;
    put({ ...curse, doneAt: Math.round(gameNow()) });
};

export const notYet = (id: string) => {
    const curse = find(id);
    // What they sent stays, as a new photo may be all that is missing
    if (curse) put({ ...curse, doneAt: undefined });
};

/** Whether lifting only unblocks, as something still has to be carried. */
export const onlyUnblocks = (curse: Curse) =>
    curse.blocks && !!curseCard(curse.card)?.carry;

const after = (curse: Curse, now: number): Curse =>
    onlyUnblocks(curse)
        ? { ...curse, blocks: false, doneAt: undefined, freedAt: now }
        : { ...curse, liftedAt: now };

export const lift = (id: string) => {
    if (id === HOLD_ID) {
        writeRecords({ "q:hold": null }, { soon: true });
        return;
    }
    const curse = find(id);
    if (curse) put(after(curse, Math.round(gameNow())));
};

/** Changes for a report that every block played before `at` should be over. */
export const liftBlocking = (at: number) => {
    const now = Math.round(gameNow());
    return Object.fromEntries(
        unlifted(records.get())
            .filter((c) => c.blocks && c.at <= at)
            .map((c) =>
                c.id === HOLD_ID
                    ? ["q:hold", null]
                    : [`q:curse-${c.id}`, after(c, now)],
            ),
    );
};

/** Longer or shorter; only for a curse with a time. */
export const extend = (id: string, minutes: number) => {
    const curse = find(id);
    if (!curse || curse.until === null) return;
    put({ ...curse, until: curse.until + minutes * MINUTE });
};

/**
 * The seekers failed it: the hiders gain the time, as a deduction below zero.
 * Said by the seekers it counts at once, else they still have to agree.
 */
export const fail = (id: string, side: "seekers" | "hiders") => {
    const curse = find(id);
    if (!curse?.failMinutes) return;
    const now = Math.round(gameNow());
    const count = Object.keys(records.get()).filter((key) =>
        key.startsWith(`q:penalty-curse-${id}-`),
    ).length;
    const penalty: Penalty = {
        id: `curse-${id}-${count}`,
        minutes: -curse.failMinutes,
        reason: `Curse of ${curse.name}`,
        at: now,
        seekersAgree: side === "seekers",
        hidersAgree: true,
    };
    writeRecords(
        {
            [`q:penalty-${penalty.id}`]: penalty,
            [`q:curse-${id}`]: {
                ...curse,
                failed: {
                    at: now,
                    side,
                    by: room.get()?.name ?? "",
                    minutes: curse.failMinutes,
                },
                // What had to be carried is gone with it
                ...(curseCard(curse.card)?.carry && { liftedAt: now }),
            } satisfies Curse,
        },
        { soon: true },
    );
};

/* News */

/** Arrivals the seekers have not closed yet. */
export const popups = atom<string[]>([]);
/** The die which has just been rolled, for a question under a curse. */
export const dieRoll = atom<(Roll & { key: number }) | null>(null);
/** The curse whose details are open, or the list of all. */
export const openedCurse = atom<string | null>(null);
export const CURSE_LIST = "list";

const told = persistentAtom<string[]>("curseTold", [], {
    encode: JSON.stringify,
    decode: JSON.parse,
});

const FRESH_MS = 15 * MINUTE;

/**
 * Sets `gameEvent` once for every curse which arrives, is done or is lifted,
 * and for every thermometer which starts, also across reloads.
 */
export const watchCurses = () => {
    const run = () => {
        const all = records.get();
        const now = gameNow();
        const hiding = hider.get().enabled;
        const news = (id: string, stamp: number, tell: () => void) => {
            if (told.get().includes(id)) return;
            told.set([...told.get().slice(-199), id]);
            if (now - stamp <= FRESH_MS) tell();
        };
        for (const value of Object.values(all)) {
            const curse = value as Curse;
            if (curse?.card !== "void" && curse?.card !== "chasm") continue;
            for (const ask of countedBy(curse)) {
                news(`roll-${curse.id}-${ask.key}`, ask.at, () => {
                    const [roll] = rollsFor(ask.key);
                    if (roll) dieRoll.set({ ...roll, key: ask.key });
                });
            }
        }
        for (const [key, value] of Object.entries(all)) {
            if (hiding && key.startsWith("q:travel-")) {
                const travel = value as Travel;
                news(`travel-${travel.key}-${travel.at}`, travel.at, () =>
                    gameEvent.set({ type: "travel", key: travel.key }),
                );
            }
            if (!key.startsWith("q:curse-")) continue;
            const curse = value as Curse;
            const say = (
                what: "played" | "done" | "lifted" | "freed",
                at: number,
            ) =>
                news(`${what}-${curse.id}-${at}`, at, () => {
                    if (what === "played") {
                        if (!isActive(curse, now, pauses())) return;
                        popups.set([...popups.get(), curse.id]);
                    }
                    gameEvent.set({ type: "curse", id: curse.id, what });
                });
            if (hiding) {
                if (curse.doneAt && curse.liftedAt === undefined) {
                    say("done", curse.doneAt);
                }
                continue;
            }
            say("played", curse.at);
            if (curse.freedAt && curse.liftedAt === undefined) {
                say("freed", curse.freedAt);
            }
            // Who reported a failure knows that it is over
            const failed = curse.failed?.at === curse.liftedAt;
            if (curse.liftedAt !== undefined && !failed) {
                say("lifted", curse.liftedAt);
            }
        }
    };
    run();
    const stops = [records.listen(run), hider.listen(run), asks.listen(run)];
    return () => stops.forEach((stop) => stop());
};
