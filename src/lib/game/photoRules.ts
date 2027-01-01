/** The photo questions of the rulebook, in our own words. */
import { AREA_PACKS, type AreaPack } from "@/lib/areas";
import type { GameSize } from "@/lib/edition";

import type { CustomPhoto, HouseRules, PhotoSettings } from "./model";
import { isAsked, regionOn, rulesInForce } from "./rules";

export interface PhotoRule {
    id: string;
    /** Reads after "Photo of". */
    name: string;
    sizes: GameSize[];
    must: string[];
    note?: string;
}

const ALL: GameSize[] = ["small", "medium", "large"];
const BIGGER: GameSize[] = ["medium", "large"];
const LARGE: GameSize[] = ["large"];

const LOOKS_TALLEST =
    "Tallest from your perspective, not the tallest in fact: a near one can beat a far, taller one";
const AT_ENTRANCE = [
    "Taken right outside a station entrance (any entrance)",
    "Roof and both sides visible",
    "Top of the building in the upper third of the picture",
];
const UP_TO_FOUR = ["Bottom of each building visible, up to four stories"];
const THREE_DETAILS = [
    "An area of at least 1.5 m by 1.5 m",
    "Three distinct details, so that someone on the spot could be sure it is this place",
];
const TRACING =
    "Trace over a map screenshot with the drawing tool, and black out the rest.";

export const PHOTO_RULES: PhotoRule[] = [
    {
        id: "building-station",
        name: "A building visible from the station",
        sizes: ALL,
        must: AT_ENTRANCE,
    },
    {
        id: "widest-street",
        name: "The widest street",
        sizes: ALL,
        must: ["Both sides of the street visible"],
        note: "The background does not have to be in it.",
    },
    { id: "tree", name: "A tree", sizes: ALL, must: ["The whole tree"] },
    {
        id: "tallest-sightline",
        name: "The tallest structure in your current sightline",
        sizes: ALL,
        must: [
            LOOKS_TALLEST,
            "Top and both sides visible",
            "Top in the upper third of the picture",
        ],
    },
    {
        id: "you",
        name: "You (a selfie)",
        sizes: ALL,
        must: [
            "Front camera",
            "Phone upright, arm stretched out",
            "Normal lens, no zoom",
        ],
    },
    {
        id: "sky",
        name: "The sky",
        sizes: ALL,
        must: [
            "Phone lying on the ground, looking straight up",
            "Normal lens, no zoom",
        ],
    },
    {
        id: "tallest-station",
        name: "The tallest building visible from the station",
        sizes: BIGGER,
        must: [LOOKS_TALLEST, ...AT_ENTRANCE],
        note: "The station itself does not count, unless a tall building with another use stands on top of it.",
    },
    {
        id: "trace-street",
        name: "The nearest street or path, traced",
        sizes: BIGGER,
        must: [
            "It is on the map app",
            "Traced from one junction to the next junction",
        ],
        note: TRACING,
    },
    {
        id: "two-buildings",
        name: "Two buildings",
        sizes: BIGGER,
        must: UP_TO_FOUR,
    },
    {
        id: "restaurant",
        name: "The inside of a restaurant",
        sizes: BIGGER,
        must: ["Taken from outside, through the window", "No zoom"],
    },
    {
        id: "park",
        name: "A park",
        sizes: BIGGER,
        must: [
            "Phone upright",
            "At least 1.5 m away from anything in the way",
            "No zoom",
        ],
    },
    {
        id: "grocery",
        name: "A grocery store aisle",
        sizes: BIGGER,
        must: [
            "Stand at the end of the aisle",
            "Shoot straight down",
            "No zoom",
        ],
    },
    {
        id: "worship",
        name: "A place of worship",
        sizes: BIGGER,
        must: THREE_DETAILS,
    },
    {
        id: "platform",
        name: "A train platform",
        sizes: BIGGER,
        must: THREE_DETAILS,
    },
    {
        id: "streets-traced",
        name: "800 m (0.5 mi) of streets, traced",
        sizes: LARGE,
        must: [
            "One continuous line with 5 turns",
            "No doubling back",
            "North at the top",
            "Every street is on the map app",
        ],
        note: TRACING,
    },
    {
        id: "mountain",
        name: "The tallest mountain visible from the station",
        sizes: LARGE,
        must: [
            LOOKS_TALLEST,
            "Top of the mountain in the upper third of the picture",
            "Zoom of 3x at most",
        ],
    },
    {
        id: "water",
        name: "The biggest body of water in your zone",
        sizes: LARGE,
        must: ["Both sides of the water, or the horizon", "Zoom of 3x at most"],
        note: "Water which does not touch your zone does not count. Biggest means the whole body of water, not only the part inside the zone.",
    },
    {
        id: "five-buildings",
        name: "Five buildings",
        sizes: LARGE,
        must: UP_TO_FOUR,
    },
];

const FROM_ENTRANCE = "Taken from a station entrance (any entrance)";
const TOP_UP = "Top in the upper third of the picture";
const STRETCHED = ["Arm stretched out", "Normal lens"];

/** Those of expert mode, which take the place of the ones above. */
export const EXPERT_PHOTOS: PhotoRule[] = [
    {
        id: "x-sky",
        name: "The sky, as a timelapse",
        sizes: ALL,
        must: [
            "Filmed for 5 minutes",
            "Sky fills at least three quarters of the picture",
            "0.5x lens",
        ],
        note: "Send the video in your group chat, then tap that you sent it outside the app.",
    },
    {
        id: "x-street",
        name: "The nearest street",
        sizes: ALL,
        must: ["Both sides of the street visible"],
    },
    {
        id: "x-above",
        name: "You, from above",
        sizes: ALL,
        must: STRETCHED,
    },
    { id: "x-front", name: "You, from the front", sizes: ALL, must: STRETCHED },
    {
        id: "x-below",
        name: "You, from below",
        sizes: ALL,
        must: [...STRETCHED, "You fill at most a fifth of the picture"],
    },
    {
        id: "x-trees",
        name: "The three trees nearest to the station",
        sizes: ALL,
        must: [FROM_ENTRANCE, "Each tree whole"],
        note: "It may take several photos.",
    },
    {
        id: "x-tallest",
        name: "The tallest structure in sight",
        sizes: ALL,
        must: ["Full width visible", TOP_UP],
    },
    {
        id: "x-tall-building",
        name: "The tallest building above three stories visible from the station",
        sizes: ALL,
        must: [FROM_ENTRANCE, "Roof and full width visible", TOP_UP],
    },
    {
        id: "x-random",
        name: "A random place in your zone",
        sizes: ALL,
        must: [
            "The app rolls a place in the zone and a direction to face",
            "Taken there, facing that way",
        ],
    },
    {
        id: "x-building",
        name: "Any building seen from the station",
        sizes: ALL,
        must: [FROM_ENTRANCE, "Bottom and full width, up to four stories"],
    },
    {
        id: "x-widest",
        name: "The widest street",
        sizes: BIGGER,
        must: ["Straight across, at eye level", "0.5x lens"],
    },
    {
        id: "x-platform",
        name: "The station platform",
        sizes: BIGGER,
        must: ["At eye level", "Zoom of 2x at most"],
    },
    {
        id: "x-roundabout",
        name: "A roundabout",
        sizes: BIGGER,
        must: ["From the edge towards the middle", "0.5x lens"],
    },
    {
        id: "x-coast",
        name: "The coastline",
        sizes: BIGGER,
        must: ["Where water meets land", "Zoom of 3x at most"],
    },
    {
        id: "x-water",
        name: "The largest inland body of water",
        sizes: BIGGER,
        must: ["Both banks, or the horizon", "Zoom of 3x at most"],
    },
    {
        id: "x-three-buildings",
        name: "Three buildings seen from the station",
        sizes: BIGGER,
        must: [FROM_ENTRANCE, "Bottom and full width, up to four stories"],
    },
    {
        id: "x-interior",
        name: "The inside of the station",
        sizes: LARGE,
        must: ["As much of the largest room as possible", "0.5x lens"],
    },
    {
        id: "x-sports",
        name: "A sports field",
        sizes: LARGE,
        must: ["From the edge towards the middle", "Normal lens"],
    },
    {
        id: "x-stops",
        name: "Every other rail stop in your zone",
        sizes: LARGE,
        must: ["Each entrance, with some of the door frame"],
    },
    {
        id: "x-mountain",
        name: "The tallest mountain visible from the station",
        sizes: LARGE,
        must: [FROM_ENTRANCE, "Zoom of 3x at most", TOP_UP],
    },
];

export const bookPhotos = (expert = false) =>
    expert ? EXPERT_PHOTOS : PHOTO_RULES;

/** What goes for every photo. */
export const PHOTO_GENERAL = [
    "In the normal picture shape of the phone",
    "No Street View, neither to answer nor to check a photo",
    '"I cannot answer" is fine when there is no such thing in the hiding zone',
];

export const photoSubject = (id: string) => `photo:${id}`;

export const MAX_CUSTOM_PHOTOS = 40;

export const customPhoto = (name: string, must = ""): CustomPhoto => ({
    id: `own-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim().slice(0, 80),
    ...(must.trim() && { must: must.trim().slice(0, 300) }),
});

/** The questions the players made up, like those of the rulebook. */
export const ownPhotos = (photos?: PhotoSettings): PhotoRule[] =>
    (photos?.custom ?? []).map(({ id, name, must }) => ({
        id,
        name,
        sizes: ALL,
        must: must ? [must] : [],
    }));

/** Those of an area pack, for its regional game. */
export const packPhotos = (pack: AreaPack | null): PhotoRule[] =>
    (pack?.photos ?? []).map((x) => ({ ...x, sizes: ALL }));

/** Those which can be asked in the regional game. */
export const regionalPhotos = (rules: Pick<HouseRules, "regional">) =>
    packPhotos(regionOn(rules)).filter((x) =>
        isAsked(photoSubject(x.id), rules),
    );

/** Also finds those which are not in play any more. */
export const ruleOfSubject = (subject: string, photos?: PhotoSettings) =>
    [
        ...PHOTO_RULES,
        ...EXPERT_PHOTOS,
        ...AREA_PACKS.flatMap(packPhotos),
        ...ownPhotos(photos),
    ].find((rule) => photoSubject(rule.id) === subject);

export const isInPlay = (
    rule: PhotoRule,
    size: GameSize,
    photos?: PhotoSettings,
    /** The expert photos are in use, and the usual ones are the extras. */
    expert = false,
) =>
    photos?.picked?.[rule.id] ??
    (rule.sizes.includes(size) &&
        (rule.id.startsWith("own-") || isExpertPhoto(rule) === expert));

const isExpertPhoto = (rule: PhotoRule) => EXPERT_PHOTOS.includes(rule);

/**
 * What may be asked: the players' own first, then those of the regional game,
 * then the rulebook's.
 */
export const photosInPlay = (
    size: GameSize,
    photos?: PhotoSettings,
    expert = false,
    /** Whose regional game counts; without them, that of the game of now. */
    rules: Pick<HouseRules, "regional"> = rulesInForce(),
) => {
    const inPlay = (list: PhotoRule[]) =>
        list.filter((rule) => isInPlay(rule, size, photos, expert));
    return [
        ...inPlay(ownPhotos(photos)),
        ...regionalPhotos(rules),
        ...inPlay([...bookPhotos(expert), ...bookPhotos(!expert)]),
    ];
};

/** How the question is named in lists. */
export const photoLabel = (rule: PhotoRule) => `Photo: ${rule.name}`;

/** Also of a question of the players which was deleted since. */
export const nameOfAsk = (ask: { subject: string; label: string }) =>
    ruleOfSubject(ask.subject)?.name ?? ask.label.replace(/^Photo: /, "");

/** For games without a room: what to send the hiders by another way. */
export const requestText = (rule: PhotoRule, minutes: number) =>
    [
        `Photo question: ${rule.name}.`,
        ...(rule.must.length > 0
            ? ["It must meet this:", ...rule.must.map((item) => `- ${item}`)]
            : []),
        ...(rule.note ? [rule.note] : []),
        `You have ${minutes} minutes.`,
    ].join("\n");
