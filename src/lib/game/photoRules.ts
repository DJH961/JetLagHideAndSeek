/** The photo questions of the rulebook, in our own words. */
import type { GameSize } from "@/lib/edition";

import type { CustomPhoto, PhotoSettings } from "./model";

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

const AT_ENTRANCE = [
    "Taken right outside a station entrance (any entrance)",
    "Roof and both sides visible",
    "Top of the building in the upper third of the picture",
];
const UP_TO_FOUR = ["Bottom of each building visible, up to four storeys"];
const THREE_DETAILS = [
    "An area of at least 1.5 m by 1.5 m",
    "Three distinct details, so that someone on the spot could be sure it is this place",
];
const TRACING =
    "Trace over a map screenshot with the drawing tool, and black out the rest.";

export const PHOTO_RULES: PhotoRule[] = [
    {
        id: "building-station",
        name: "A building seen from the station",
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
        name: "The tallest structure you can see now",
        sizes: ALL,
        must: [
            "Tallest as it looks from where you stand, not in fact",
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
        name: "The tallest building seen from the station",
        sizes: BIGGER,
        must: ["Tallest as it looks from there", ...AT_ENTRANCE],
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
        name: "800 m of streets, traced",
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
        name: "The tallest mountain seen from the station",
        sizes: LARGE,
        must: [
            "Tallest as it looks from there",
            "Top of the mountain in the upper third of the picture",
            "Zoom of 3x at most",
        ],
    },
    {
        id: "water",
        name: "The biggest body of water in your zone",
        sizes: LARGE,
        must: [
            "Both sides of the water, or the horizon",
            "Zoom of 3x at most",
        ],
        note: "Water which does not touch your zone does not count. Biggest means the whole body of water, not only the part inside the zone.",
    },
    {
        id: "five-buildings",
        name: "Five buildings",
        sizes: LARGE,
        must: UP_TO_FOUR,
    },
];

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

/** Also finds those which are not in play any more. */
export const ruleOfSubject = (subject: string, photos?: PhotoSettings) =>
    [...PHOTO_RULES, ...ownPhotos(photos)].find(
        (rule) => photoSubject(rule.id) === subject,
    );

export const isInPlay = (
    rule: PhotoRule,
    size: GameSize,
    photos?: PhotoSettings,
) => photos?.picked?.[rule.id] ?? rule.sizes.includes(size);

/** What may be asked: the players' own first, then the rulebook's. */
export const photosInPlay = (size: GameSize, photos?: PhotoSettings) =>
    [...ownPhotos(photos), ...PHOTO_RULES].filter((rule) =>
        isInPlay(rule, size, photos),
    );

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
