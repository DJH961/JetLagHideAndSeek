/**
 * The way through a game: set-up and agreement, who hides, the end screen,
 * the leaderboard and the two resets. No React.
 */
import { persistentAtom } from "@nanostores/persistent";
import _ from "lodash";
import { atom, computed } from "nanostores";

import { AREA_PACKS, type AreaPack } from "@/lib/areas";
import {
    additionalMapGeoLocations,
    customStations,
    defaultUnit,
    disabledStations,
    displayHidingZonesOptions,
    hidingRadius,
    hidingRadiusUnits,
    includeDefaultStations,
    mapGeoLocation,
    polyGeoJSON,
    useCustomStations,
} from "@/lib/context";
import {
    type Distance,
    type Edition,
    edition,
    EDITIONS,
    EXPERT_DISTANCES,
    type GameSize,
    gameSize,
} from "@/lib/edition";
import { hider } from "@/lib/hider";
import { setHiderEnabled } from "@/lib/hiderController";
import { type Player, players, type Role } from "@/lib/share/gameRoom";
import { readGameArea, readStations } from "@/lib/share/mapState";
import {
    leaveRoom,
    room,
    roomStarted,
    startNewRound,
} from "@/lib/share/roomSession";

import { defaultTeam, joinNames, savedResult, startHiding } from "./clock";
import { CURSES } from "./curses";
import {
    agreements,
    curseDeck,
    gameClock,
    gameNow,
    houseRules,
    records,
    results,
    roundPlan,
    writeRecords,
} from "./ledger";
import { localCards } from "./localCurses";
import {
    type Agreement,
    type CurseDeck,
    type HouseRules,
    type Result,
    type Reveal,
    type RoundPlan,
    UNDO_SECONDS,
} from "./model";
import { ownPhotos, photosInPlay } from "./photoRules";
import { regionalCodes, regionHere, regionsNear } from "./regionalGame";
import { restText } from "./rests";
import {
    choicesOf,
    LENGTH_COMPARE,
    LEVEL_CHOICES,
    type ListId,
    LISTS,
    otherLocalChoices,
    pickCodes,
    regionalChoices,
    SWITCHES,
    type SwitchId,
} from "./ruleChoices";
import {
    answerMinutes,
    hasExtras,
    HIDING_MINUTES,
    isAsked,
    tentacleSetting,
    tentacleText,
    thermometerDistances,
} from "./rules";

const soon = { soon: true };
const stamp = () => Math.round(gameNow());

/* Distances */

export type DistanceKind = "radius" | "thermometer";

const METRES: Record<Distance["unit"], number> = {
    meters: 1,
    kilometers: 1000,
    miles: 1609.344,
};

/** The same distance is the same question, whatever the unit. */
export const metres = ({ value, unit }: Distance) =>
    Math.round(value * METRES[unit]);

export const sortDistances = (list: Distance[]) =>
    [...list]
        .sort((a, b) => metres(a) - metres(b))
        .filter((d, i, all) => i === 0 || metres(d) !== metres(all[i - 1]));

export const standardDistances = (
    kind: DistanceKind,
    chosen: Edition,
    size: GameSize,
    expert = false,
): Distance[] =>
    expert
        ? [...EXPERT_DISTANCES[chosen][kind][size]]
        : kind === "radius"
          ? [...EDITIONS[chosen].radar]
          : [...thermometerDistances(chosen, size)];

/** What to store for a list; undefined when it is the standard one again. */
export const distancesChange = (
    rules: HouseRules,
    kind: DistanceKind,
    list: Distance[],
    standard: Distance[],
): HouseRules["distances"] => {
    const next = { ...rules.distances };
    const sorted = sortDistances(list);
    const usual =
        sorted.length === standard.length &&
        sortDistances(standard).every(
            (d, i) => metres(d) === metres(sorted[i]),
        );
    if (usual) delete next[kind];
    else next[kind] = sorted;
    return Object.keys(next).length ? next : undefined;
};

export const distanceText = ({ value, unit }: Distance) =>
    `${value} ${{ meters: "m", kilometers: "km", miles: "mi" }[unit]}`;

/** OpenStreetMap filters of stations, in words; the first which fits counts. */
const STATION_KINDS: [RegExp, string][] = [
    [/subway=yes/, "metro"],
    [/light_rail=yes/, "light rail"],
    [/railway=(station|halt|stop)\b/, "train"],
    [/tram_stop/, "tram"],
    [/bus_stop/, "bus"],
    [/ferry/, "ferry"],
    [/funicular/, "funicular"],
    [/aerialway/, "cable car"],
];

/** "Train, tram and bus stops", "Train stations"; empty for none. */
export const stationKinds = (filters: string[]) => {
    const kinds = [
        ...new Set(
            filters.map(
                (f) =>
                    STATION_KINDS.find(([known]) => known.test(f))?.[1] ??
                    f
                        .replace(/[[\]"]/g, "")
                        .split("=")
                        .at(-1)!
                        .replaceAll("_", " "),
            ),
        ),
    ];
    if (!kinds.length) return "";
    const text = joinNames(kinds);
    return `${text[0].toUpperCase()}${text.slice(1)} ${text === "train" ? "stations" : "stops"}`;
};

/* The set-up and agreeing to it */

/** A short stable print of something long. */
const print = (value: unknown) => {
    const text = JSON.stringify(value);
    let hash = 5381;
    for (let i = 0; i < text.length; i++) {
        hash = (Math.imul(hash, 33) ^ text.charCodeAt(i)) >>> 0;
    }
    return `${text.length}.${hash.toString(36)}`;
};

/** In the order of the set-up: the game, then the four groups of rules. */
export const SETUP_PARTS = {
    area: "Game area",
    stations: "Stations",
    radius: "Zone radius",
    size: "Game size",
    hiding: "Hiding time",
    // Questions
    picks: "Questions",
    extras: "Extra questions",
    regional: "Regional questions",
    lists: "Lists of questions",
    distances: "Distances",
    tentacles: "Tentacles",
    photos: "Photo questions",
    // Asking and answering
    times: "Time to answer",
    late: "Late answers",
    veto: "Veto",
    randomize: "Randomize",
    once: "No question twice",
    undo: "Undo",
    // Cards and curses
    appCards: "Hider cards",
    more: "Cards and curses",
    cards: "Curses left out",
    deck: "Curse cards",
    // Rests and map edge
    rests: "Rest times",
    edge: "Edge of the map",
} as const;

export type SetupPart = keyof typeof SETUP_PARTS;

export interface SetupSource {
    area: ReturnType<typeof readGameArea>;
    stations: ReturnType<typeof readStations>;
    size: GameSize;
    edition: Edition;
    hidingMinutes: number;
    rules: HouseRules;
    deck?: CurseDeck | null;
}

/** Absent from the text when as in the rulebook, as older phones have none. */
const ownTentacles = (rules: HouseRules, size: GameSize, chosen: Edition) => {
    // Which kinds are switched off is part of the questions
    const text = tentacleText(chosen, size, tentacleSetting(rules));
    return text === tentacleText(chosen, size, {}) ? undefined : text;
};

const LIST_IDS = Object.keys(LISTS) as ListId[];
const MORE: SwitchId[] = ["xNo", "xVeto", "xCurses"];
const codes = (list: string[]) => list.join() || undefined;

/** The house rules as parts of the set-up. */
const ruleParts = (
    rules: HouseRules,
    size: GameSize,
    chosen: Edition,
    /** Those whose regional game can matter. */
    packs: AreaPack[],
) => ({
    // Left out when as usual, so that older phones read the same text
    picks: codes(pickCodes(rules)),
    regional: regionalCodes(rules, packs),
    lists: codes([
        ...LIST_IDS.filter((id) => rules[id]),
        ...(rules.xLevels ? ["xLevels"] : []),
        ...(rules.measuring === false ? ["measuring"] : []),
    ]),
    once: codes(rules.xOnce ? ["xOnce"] : []),
    more: codes(MORE.filter((id) => rules[id])),
    veto: rules.veto,
    times: [
        answerMinutes("radius", size, rules),
        answerMinutes("photo", size, rules),
    ],
    late: [
        rules.clockStops !== false,
        rules.noCards === true,
        // Only when it differs, so that older phones read the same text
        ...(rules.lateResume === false ? ["no resume"] : []),
        ...(rules.queueGap === false ? ["no minute between"] : []),
        ...(rules.paste ? ["paste"] : []),
        ...(rules.noTimer ? ["no timer"] : []),
    ],
    randomize: [rules.randomizeSame !== false, rules.randomizeTime ?? "new"],
    undo: rules.undoSeconds ?? UNDO_SECONDS,
    edge: rules.edge ?? "inside",
    distances: [
        rules.distances?.radius?.map(metres) ?? null,
        rules.distances?.thermometer?.map(metres) ?? null,
        rules.longRadars === true,
        rules.freeThermometer === true,
        // Only when it differs, so that older phones read the same text
        ...(rules.freeRadar === false ? ["no free radar"] : []),
    ],
    tentacles: ownTentacles(rules, size, chosen),
    rests: (rules.rests ?? []).map(restText).sort(),
    cards: [...(rules.cardsOff ?? [])].sort(),
    extras: hasExtras(rules) ? undefined : false,
    // Absent with real cards, so that older phones read the same text
    appCards: rules.appCards && [
        [...(rules.appCards.sets ?? [])].sort(),
        !!rules.appCards.balanced,
    ],
    photos: print([
        // Those of a regional game are part of it
        photosInPlay(size, rules.photos, rules.xPhotos, {})
            .map((p) => p.id)
            .sort(),
        ownPhotos(rules.photos).map((p) => [p.id, p.name, p.must]),
    ]),
});

/**
 * The set-up as a text which is the same on every phone. Who hides is not part
 * of it, so that it needs no new review each round.
 */
export const setupText = ({
    area,
    stations,
    size,
    edition: chosen,
    hidingMinutes,
    rules,
    deck,
}: SetupSource) => {
    const id = (place: typeof area.location) =>
        place && `${place.properties.osm_type}${place.properties.osm_id}`;
    const parts: Record<SetupPart, unknown> = {
        area: print([
            id(area.location),
            area.additionalLocations
                .map((a) => `${id(a.location)}${a.added ? "+" : "-"}`)
                .sort(),
            area.polygon?.features.map((f) => f.geometry),
        ]),
        stations: print([
            [...stations.zoneOptions].sort(),
            stations.useCustomStations,
            stations.useCustomStations && stations.includeDefaultStations,
            stations.useCustomStations &&
                stations.customStations.map((s) => s.id).sort(),
            [...stations.disabledStations].sort(),
        ]),
        radius: `${stations.hidingRadius} ${stations.hidingRadiusUnits}`,
        size: `${size} ${chosen}`,
        hiding: hidingMinutes,
        ...ruleParts(rules, size, chosen, regionsNear(area)),
        // Not who uploaded it, or when
        deck: deck?.cards.length
            ? print(
                  deck.cards.map((c) => [
                      c.number,
                      c.name,
                      c.task,
                      c.minutes,
                      c.blocks,
                      c.card,
                  ]),
              )
            : null,
    };
    return JSON.stringify(parts);
};

/** The names of what differs between two set-up texts. */
export const setupChanges = (before: string, now: string): string[] => {
    try {
        const a = JSON.parse(before);
        const b = JSON.parse(now);
        return (Object.keys(SETUP_PARTS) as SetupPart[])
            .filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))
            .map((k) => SETUP_PARTS[k]);
    } catch {
        return [];
    }
};

/* What differs, in words */

const onOff = (on: boolean) => (on ? "on" : "off");

const lengths = (list: number[] | null) =>
    list
        ?.map((m) => (m < 1000 ? `${m} m` : `${+(m / 1000).toFixed(2)} km`))
        .join(", ") ?? "as in the rulebook";

const has = (value: unknown, id: string) =>
    String(value ?? "")
        .split(",")
        .includes(id);
const switched = (id: SwitchId, value: unknown): [string, string] => [
    SWITCHES[id].name,
    onOff(has(value, id)),
];

/** Name and value of each thing a part holds; the others are not shown. */
const WORDS: Partial<Record<SetupPart, (value: any) => [string, string][]>> = {
    radius: (text: string) => {
        const [value, unit] = text.split(" ");
        return [
            [
                "Zone radius",
                distanceText({ value: +value, unit: unit as Distance["unit"] }),
            ],
        ];
    },
    size: (text: string) => [["Game size", text.replace(" ", ", ")]],
    hiding: (min) => [["Hiding time", `${min} min`]],
    lists: (value) => [
        ...LIST_IDS.map((id): [string, string] => [
            LISTS[id].name,
            has(value, id) ? LISTS[id].other : "the usual list",
        ]),
        switched("xLevels", value),
        ["Measuring questions", has(value, "measuring") ? "left out" : "on"],
    ],
    once: (value) => [switched("xOnce", value)],
    more: (value) => MORE.map((id) => switched(id, value)),
    veto: (veto) => [
        ["A vetoed question", veto === "block" ? "blocked" : "2x cost"],
    ],
    times: ([questions, photos]) => [
        ["Time to answer", `${questions} min`],
        ["Time for photos", `${photos} min`],
    ],
    late: ([stops, none, ...less]) => [
        ["Time limit for questions", onOff(!less.includes("no timer"))],
        ["Clock stop for late answers", onOff(stops)],
        ["No cards for late answers", onOff(none)],
        ["Resuming late answers", onOff(!less.includes("no resume"))],
        [
            "A minute between waiting questions",
            onOff(!less.includes("no minute between")),
        ],
    ],
    randomize: ([same, time]) => [
        ["Randomize repeating", onOff(same)],
        ["Time after Randomize", time === "rest" ? "the rest" : "new"],
    ],
    undo: (seconds) => [["Undo time", seconds ? `${seconds} s` : "off"]],
    edge: (edge) => [
        [
            "Hiding",
            edge === "zone" ? "in the full zone" : "only inside the map",
        ],
    ],
    rests: (rests) => [["Rest", rests?.join(" and ") || "none"]],
    cards: (off) => [["Curses left out", `${countHere(off) || "none"}`]],
    appCards: (value) => [["Hider cards", appCardsText(value)]],
    distances: ([radar, thermometer, long, free, listedOnly]) => [
        ["Radar list", lengths(radar)],
        ["Thermometer list", lengths(thermometer)],
        ["Wide radars", onOff(long)],
        ["Any thermometer distance", onOff(free)],
        ["Any radar distance", onOff(!listedOnly)],
    ],
    tentacles: (text) => [["Tentacles", text ?? "as in the rulebook"]],
};

/** Not those of a region the game is not in. */
const countHere = (off: string[] = []) =>
    off.filter(
        (id) =>
            CURSES.some((c) => c.id === id) ||
            localCards.get().some((c) => c.id === id),
    ).length;

/** "in the app, with the expansion pack, balanced". */
export const appCardsText = (value?: [string[], boolean]) =>
    !value
        ? "real cards"
        : [
              "in the app",
              ...value[0].map((set) =>
                  set === "expansion"
                      ? "with the expansion pack"
                      : // Chosen for another place, it does nothing here
                        localCards.get().length > 0 && "with regional curses",
              ),
              value[1] && "balanced",
          ]
              .filter(Boolean)
              .join(", ");

interface Difference {
    name: string;
    /** Absent: too much to show. */
    was?: string;
    now?: string;
}

type Parts = Partial<Record<SetupPart, unknown>>;

const KIND_NAMES = {
    matching: "Matching questions",
    measuring: "Measuring questions",
    weather: "Weather questions",
    tentacles: "Kinds of tentacles",
};
/** More changes than this to one kind of question are not listed singly. */
const MOST_LISTED = 3;

/** Which questions can be asked, whether chosen singly or as extras. */
const askedIn = ({ picks, extras }: Parts) => {
    const list = String(picks ?? "").split(",");
    return (subject: string) =>
        list.includes(`+${subject}`) ||
        (!list.includes(`-${subject}`) &&
            isAsked(subject, { extras: extras as false | undefined }));
};

const askedDifferences = (a: Parts, b: Parts): Difference[] => {
    const [was, now] = [askedIn(a), askedIn(b)];
    const line = (name: string, subject: string): Difference[] =>
        was(subject) === now(subject)
            ? []
            : [{ name, was: onOff(was(subject)), now: onOff(now(subject)) }];
    const levels = LEVEL_CHOICES.flatMap((x) =>
        line(`${x.name} (${x.kind})`, x.subject),
    );
    return [
        ...(["matching", "measuring", "weather", "tentacles"] as const).flatMap(
            (kind) => {
                const all = choicesOf(kind);
                const each = all.flatMap((x) =>
                    line(
                        // "Museum" is in more than one kind
                        kind === "weather" ? x.name : `${x.name} (${kind})`,
                        x.subject,
                    ),
                );
                if (each.length <= MOST_LISTED) return each;
                const count = (asked: typeof now) => {
                    const usual = all.filter((x) => !x.other);
                    const on = usual.filter((x) => asked(x.subject)).length;
                    return on === 0
                        ? "off"
                        : on === usual.length
                          ? "on"
                          : `${on} of ${usual.length}`;
                };
                const [old, next] = [count(was), count(now)];
                // As many as before, but others
                return [
                    old === next
                        ? { name: KIND_NAMES[kind] }
                        : { name: KIND_NAMES[kind], was: old, now: next },
                ];
            },
        ),
        ...line("Shorter or longer for station names", LENGTH_COMPARE),
        ...line("Radar", "radius"),
        ...line("Thermometer", "thermometer"),
        ...(levels.length <= MOST_LISTED
            ? levels
            : [{ name: "Levels of divisions" }]),
    ];
};

/** The regional game, then its switches; those are kept while it is off. */
const regionalDifferences = (a: unknown, b: unknown): Difference[] => {
    const [was, now] = [a, b].map((x) => (x ?? {}) as Record<string, string[]>);
    return AREA_PACKS.flatMap((pack): Difference[] => {
        const [old, next] = [was[pack.id], now[pack.id]];
        if (!old !== !next) {
            return [
                {
                    name: SETUP_PARTS.regional,
                    was: old ? pack.name : "off",
                    now: next ? pack.name : "off",
                },
            ];
        }
        if (!old) return [];
        const { added, left } = regionalChoices(pack);
        const known = [...added, ...left, ...otherLocalChoices(pack)];
        const codes = _.xor(old, next);
        const subjects = _.uniq(codes.map((x) => x.slice(1)));
        if (subjects.length > MOST_LISTED) {
            return [{ name: SETUP_PARTS.regional }];
        }
        return subjects.flatMap((subject): Difference[] => {
            const choice = known.find((x) => x.subject === subject);
            if (!choice) return [{ name: SETUP_PARTS.regional }];
            const is = next.includes(`+${subject}`)
                ? true
                : next.includes(`-${subject}`)
                  ? false
                  : // Back to how it starts
                    old.includes(`-${subject}`);
            return [
                {
                    name: `${choice.name} (${choice.kind})`,
                    was: onOff(!is),
                    now: onOff(is),
                },
            ];
        });
    });
};

const differences = (a: Parts, b: Parts): Difference[] =>
    (Object.keys(SETUP_PARTS) as SetupPart[]).flatMap((k): Difference[] => {
        if (k === "extras") return [];
        if (k === "picks") return askedDifferences(a, b);
        if (JSON.stringify(a[k]) === JSON.stringify(b[k])) return [];
        if (k === "regional") return regionalDifferences(a[k], b[k]);
        const words = WORDS[k];
        if (!words) return [{ name: SETUP_PARTS[k] }];
        const old = words(a[k]);
        return words(b[k]).flatMap(([name, now], i) =>
            now === old[i][1] ? [] : [{ name, was: old[i][1], now }],
        );
    });

/** "Undo time is now 15 s", one for each thing which differs. */
export const setupSentences = (before: string, now: string): string[] => {
    try {
        return differences(JSON.parse(before), JSON.parse(now)).map((d) =>
            d.now === undefined
                ? `${d.name} changed`
                : `${d.name} is now ${d.now}`,
        );
    } catch {
        return [];
    }
};

/** "time to answer 5 > 10 min"; empty if nothing would differ. */
export const ruleChangeText = (
    rules: HouseRules,
    change: Partial<HouseRules>,
    size: GameSize,
) => {
    // A request travels as JSON, where null stands for "as in the rulebook"
    const next = Object.fromEntries(
        Object.entries({ ...rules, ...change }).filter(([, v]) => v !== null),
    ) as unknown as HouseRules;
    const chosen = edition.get() ?? "metric";
    const here = regionHere.get();
    const parts = (x: HouseRules) => ({
        ...ruleParts(x, size, chosen, here ? [here] : []),
        tentacles: tentacleText(chosen, size, tentacleSetting(x)),
    });
    return differences(parts(rules), parts(next))
        .map(({ name, was, now }) => {
            const label = name[0].toLowerCase() + name.slice(1);
            if (now === undefined) return `${label} changed`;
            const unit = / (min|s)$/.exec(now)?.[0];
            const old =
                unit && was!.endsWith(unit) ? was!.slice(0, -unit.length) : was;
            return `${label} ${old} > ${now}`;
        })
        .join(", ");
};

export const hidingMinutesOf = (plan: RoundPlan | null, size: GameSize) =>
    plan?.minutes || HIDING_MINUTES[size];

/** The set-up as it is now. */
export const setupNow = computed(
    [
        mapGeoLocation,
        additionalMapGeoLocations,
        polyGeoJSON,
        hidingRadius,
        hidingRadiusUnits,
        displayHidingZonesOptions,
        useCustomStations,
        customStations,
        includeDefaultStations,
        disabledStations,
        gameSize,
        edition,
        roundPlan,
        houseRules,
        curseDeck,
    ],
    () =>
        setupText({
            area: readGameArea(),
            stations: readStations(),
            size: gameSize.get(),
            edition: edition.get() ?? "metric",
            hidingMinutes: hidingMinutesOf(roundPlan.get(), gameSize.get()),
            rules: houseRules.get(),
            deck: curseDeck.get(),
        }),
);

/** Who still has to agree, and whether the round may start. */
export const agreementState = (
    list: Pick<Player, "clientId" | "name">[],
    hiderIds: string[],
    given: Agreement[],
    what: string,
) => {
    const agreed = new Set(
        given.filter((a) => a.what === what).map((a) => a.clientId),
    );
    const hiding = list.filter((p) => hiderIds.includes(p.clientId));
    const seeking = list.filter((p) => !hiderIds.includes(p.clientId));
    const hidersOk = hiding.some((p) => agreed.has(p.clientId));
    const seekersOk = seeking.some((p) => agreed.has(p.clientId));
    return {
        agreed: list.filter((p) => agreed.has(p.clientId)),
        waiting: list.filter((p) => !agreed.has(p.clientId)),
        hidersOk,
        seekersOk,
        ready: hidersOk && seekersOk,
    };
};

const myId = () => room.get()?.clientId ?? "me";

export const writePlan = (change: Partial<RoundPlan>) => {
    const old = roundPlan.get();
    writeRecords(
        {
            "q:plan": {
                hiders: [],
                minutes: 0,
                ...old,
                ...change,
                by: room.get()?.name ?? "",
                at: stamp(),
            } satisfies RoundPlan,
        },
        soon,
    );
};

export const toggleHider = (clientId: string) => {
    const ids = roundPlan.get()?.hiders ?? [];
    writePlan({
        hiders: ids.includes(clientId)
            ? ids.filter((id) => id !== clientId)
            : [...ids, clientId],
    });
};

export const planRole = (
    plan: RoundPlan | null,
    clientId: string,
): Role | null =>
    plan?.hiders.length
        ? plan.hiders.includes(clientId)
            ? "hider"
            : "seeker"
        : null;

export const myRole = (): Role => (hider.get().enabled ? "hider" : "seeker");

/** Only ever from something the player sees happen. */
export const takeRole = (role: Role | null) => {
    if (role && role !== myRole()) setHiderEnabled(role === "hider");
};

export const agree = () => {
    const session = room.get();
    if (!session) return;
    writeRecords(
        {
            [`q:agree-${session.clientId}`]: {
                clientId: session.clientId,
                name: session.name,
                what: setupNow.get(),
                at: stamp(),
            } satisfies Agreement,
        },
        soon,
    );
};

/** Starts the hiding time as planned; false unless both sides agreed. */
export const startRound = () => {
    const plan = roundPlan.get();
    const list = players.get();
    const what = setupNow.get();
    if (!plan) return false;
    const { ready } = agreementState(list, plan.hiders, agreements.get(), what);
    if (!ready) return false;
    const hiders = list
        .filter((p) => plan.hiders.includes(p.clientId))
        .map(({ clientId, name }) => ({ clientId, name }));
    const started = startHiding({
        minutes: hidingMinutesOf(plan, gameSize.get()),
        team: plan.team ?? defaultTeam(hiders, results.get()),
        hiders,
    });
    if (started) {
        // Who did not agree to this round has nothing which could change
        const old = agreements.get().filter((a) => a.what !== what);
        writeRecords(
            {
                "q:plan": null,
                ...Object.fromEntries(
                    old.map((a) => [`q:agree-${a.clientId}`, null]),
                ),
            },
            soon,
        );
    }
    return started;
};

/* After the round */

/**
 * In turn: who hid longest ago, or never, as many as hid last. Never somebody
 * of the run in first place, unless there is nobody else.
 */
export const suggestNextHiders = (
    list: Pick<Player, "clientId" | "name">[],
    done: Result[],
    last: string[],
) => {
    const count = Math.max(1, Math.min(last.length, list.length - 1));
    const turn = (p: Pick<Player, "clientId" | "name">) => {
        const at = done.findLastIndex((r) => r.names.includes(p.name));
        return at < 0 && last.includes(p.clientId) ? done.length : at;
    };
    const best = Math.max(...done.map((r) => r.total));
    const first = done.filter((r) => r.total === best).flatMap((r) => r.names);
    const others = list.filter((p) => !first.includes(p.name));
    return [...(others.length ? others : list)]
        .sort((a, b) => turn(a) - turn(b))
        .slice(0, count)
        .map((p) => p.clientId);
};

/** Every run, longest first; equal times share a rank. */
export const leaderboard = (all: Result[], id?: string) => {
    const sorted = [...all].sort((a, b) => b.total - a.total || a.at - b.at);
    const rows = sorted.map((result) => ({
        result,
        rank: 1 + sorted.filter((r) => r.total > result.total).length,
        current: result.id === id,
    }));
    const mine = all.find((r) => r.id === id);
    const others = all.filter((r) => r.id !== id);
    const newBest =
        !!mine &&
        others.length > 0 &&
        others.every((r) => mine.total > r.total);
    return { rows, newBest };
};

/** For a hider, by their own tap, once the round is over and saved. */
export const revealHiding = () => {
    const session = room.get();
    const { station, spot } = hider.get();
    const clock = gameClock.get();
    if (!session || !station || !savedResult(clock, results.get())) {
        return false;
    }
    const { name, lat, lng } = station;
    writeRecords(
        {
            [`q:reveal-${session.clientId}`]: {
                name: session.name,
                station: { name, lat, lng },
                ...(spot && { spot: { lat: spot.lat, lng: spot.lng } }),
                at: stamp(),
            } satisfies Reveal,
        },
        soon,
    );
    return true;
};

export const isMyRound = (ids: string[]) => ids.includes(myId());

/** The next round hides as long as this one; 0 follows the game size. */
const keepHidingTime = () => {
    const clock = gameClock.get();
    if (!clock) return;
    const planned = clock.plannedMinutes ?? clock.hidingMinutes;
    const minutes = planned === HIDING_MINUTES[clock.size] ? 0 : planned;
    // Also back to the usual time, over one planned before
    if (minutes || roundPlan.get()?.minutes) writePlan({ minutes });
};

export const newRound = () => {
    keepHidingTime();
    startNewRound();
};

export const nextRound = (hiderIds: string[] | null) => {
    if (hiderIds) {
        writePlan({ hiders: hiderIds, team: undefined });
        takeRole(null);
    }
    newRound();
    if (hiderIds) takeRole(planRole(roundPlan.get(), myId()));
};

/* What this phone has seen of the screens */

export interface Seen {
    /** Set-up text dismissed. */
    setup?: string;
    /** `hidingFrom` of the kick-off shown. */
    kickoff?: number;
    /** Of the end screen closed: when found, and whether saved. */
    end?: string;
    /** When the game ended whose final screen was closed. */
    over?: number;
}

export const seenFlow = persistentAtom<Seen>(
    "flowSeen",
    {},
    { encode: JSON.stringify, decode: JSON.parse },
);
export const see = (change: Seen) =>
    seenFlow.set({ ...seenFlow.get(), ...change });

/** "closed": left to change something, with a way back. */
export const setupScreen = atom<"off" | "open" | "closed">("off");
/** The end screen opened by hand; "next" goes to picking the next hider. */
export const endScreen = atom<"off" | "open" | "next">("off");
/** The final screen of the whole game, opened by hand. */
export const finalScreen = atom(false);

export const openSetup = () => {
    // One without hiders only keeps the hiding time
    if (!roundPlan.get()?.hiders.length) {
        writePlan({
            hiders: players
                .get()
                .filter((p) => p.role === "hider")
                .map((p) => p.clientId),
        });
    }
    setupScreen.set("open");
};

/** What the automatic opening remembers: the set-up and who hides. */
export const setupKey = (what: string, hiders: string[]) =>
    `${what}|${[...hiders].sort().join()}`;

export const endKey = (foundAt: number, saved: boolean) =>
    `${foundAt}:${saved ? "saved" : "open"}`;

/* Game size and edition, the same on every phone of a room */

interface SizeRecord {
    size: GameSize;
    edition: Edition;
}

const sharedSize = () => records.get()["q:size"] as SizeRecord | undefined;

const writeSize = () => {
    if (!room.get()) return;
    const value = {
        size: gameSize.get(),
        edition: edition.get() ?? "metric",
    } satisfies SizeRecord;
    const old = sharedSize();
    if (old?.size === value.size && old.edition === value.edition) return;
    writeRecords({ "q:size": value }, soon);
};

/** Returns how to stop. */
export const startSetupSync = () => {
    let following = false;
    const follow = () => {
        const shared = sharedSize();
        if (!shared || !room.get()) return;
        following = true;
        // The radius comes with the stations
        gameSize.set(shared.size);
        if (edition.get() !== shared.edition) {
            edition.set(shared.edition);
            defaultUnit.set(EDITIONS[shared.edition].defaultUnit);
        }
        following = false;
    };
    let last = JSON.stringify(sharedSize());
    const changed = () => {
        if (!following) writeSize();
    };
    follow();
    const stops = [
        records.listen(() => {
            const next = JSON.stringify(sharedSize());
            if (next === last) return;
            last = next;
            follow();
        }),
        gameSize.listen(changed),
        edition.listen(changed),
        roomStarted.listen(writeSize),
    ];
    return () => stops.forEach((stop) => stop());
};

/* Resets */

/** What stays through "Reset games". */
const KEPT = ["q:rules", "q:size", "q:deck"];

/** Questions, clock, curses, results and agreements, for everybody. */
export const resetGames = () => {
    writeRecords(
        Object.fromEntries(
            Object.keys(records.get())
                .filter((key) => !KEPT.includes(key))
                .map((key) => [key, null]),
        ),
        soon,
    );
    startNewRound();
    see({
        setup: undefined,
        kickoff: undefined,
        end: undefined,
        over: undefined,
    });
    finalScreen.set(false);
    setupScreen.set("off");
    endScreen.set("off");
};

/**
 * Everything this app keeps. Listed one by one, as other sites of the same
 * origin share the storage.
 */
export const STORED_KEYS = [
    "additionalMapGeoLocations",
    "weatherForecast",
    "randomSpots",
    "alertRepeat",
    "alertSound",
    "alertVibrate",
    "allowGooglePlusCodes",
    "animateMapMovements",
    "answersSeen",
    "autoSave",
    "autoZoom",
    "checkSeen",
    "colorblindMode",
    "questionColours",
    "curseCasting",
    "cursePopups",
    "curseSecrets",
    "startValues",
    "curseStarts",
    "curseTold",
    "curseSeen",
    "curseWatches",
    "customInitPreference",
    "customPresets",
    "customStations",
    "defaultCustomQuestions",
    "defaultUnit",
    "disabledStations",
    "displayHidingZones",
    "displayHidingZonesOptions",
    "displayHidingZonesStyle",
    "disregardedStations",
    "stationsLeft",
    "drawsSeen",
    "edition",
    "endgameGuess",
    "endgameWalk",
    "endgameWalkShown",
    "enteredSeen",
    "flowSeen",
    "followGps",
    "followGpsPaused",
    "followMe",
    "freezeSpots",
    "gameRecords",
    "gameSize",
    "handExtra",
    "heldSendKnown",
    "hidePushes",
    "hider",
    "hiderCardMotion",
    "hiderDeck",
    "hidingRadius",
    "hidingRadiusUnits",
    "includeDefaultStations",
    "keepScreenOn",
    "lineColourWords",
    "locationHidden",
    "mapBackup",
    "mapGeoLocation",
    "mapStyle",
    "mapStyleBefore",
    "mergeStops",
    "minutePushes",
    "noticesRung",
    "noticesTold",
    "notifyOn",
    "notifyPrompted",
    "overpassCustomHost",
    "overpassHost",
    "ownCurses",
    "permanentOverlay",
    "placeWithoutGps",
    "playerLooks",
    "playWithoutGps",
    "polyGeoJSON",
    "preparedArea",
    "pushMember",
    "questions",
    "readyAreaStations",
    "recentCategories",
    "room",
    "roomMembership",
    "roomName",
    "roomSeenCheck",
    "ruleSets",
    "draftMakers",
    "hiddenDrafts",
    "restPushes",
    "seekerTrail",
    "serviceFilter",
    "serviceFilterAsked",
    "setupCardClosed",
    "shareLocation",
    "shownLines",
    "showOtherStations",
    "hiderStationsTab",
    "askedNear",
    "asksThere",
    "showTutorials",
    "stationGrouping",
    "stationsChosen",
    "trainStopsFromBefore",
    "theme",
    "thunderforestApiKey",
    "useCustomStations",
    "tryQuestions",
    "topKnown",
];

/** Leaves the room and forgets all; `reload` then starts as on the first day. */
export const resetEverything = (
    reload: () => void,
    storage: Pick<Storage, "removeItem">[] = [localStorage, sessionStorage],
) => {
    leaveRoom();
    for (const store of storage) {
        for (const key of STORED_KEYS) store.removeItem(key);
    }
    reload();
};
