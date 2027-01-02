/**
 * Rules kept under a name on this phone, and as text to pass on: size of the
 * game, zone radius, hiding time, house rules, photo questions and numbered
 * curse cards. Never the area, the stations or anything of a running game.
 */
import { persistentAtom } from "@nanostores/persistent";
import _ from "lodash";
import { computed } from "nanostores";
import { z } from "zod";

import { hidingRadius, hidingRadiusUnits } from "@/lib/context";
import { edition } from "@/lib/edition";
import { readGameArea, readStations } from "@/lib/share/mapState";

import { hidingMinutesOf, setupSentences, setupText, writePlan } from "./flow";
import { curseDeck, houseRules, isLocked, roundPlan, sizeNow } from "./ledger";
import { type HouseRules, type SetupChange, UNDO_SECONDS } from "./model";
import { MAX_CUSTOM_PHOTOS } from "./photoRules";
import { requestSetup } from "./requests";
import { isRest, MAX_RESTS } from "./rests";
import { type Preset, PRESET_NAMES, withPreset } from "./ruleChoices";
import { byNumber, deckDelta, photoDelta } from "./setupChange";

const units = z.enum(["meters", "kilometers", "miles"]);
const distance = z.object({
    value: z.number().positive().finite().max(100_000),
    unit: units,
});
const distances = z.array(distance).max(50).optional();
const minutes = z.number().int().min(1).max(60).optional();
const flag = z.boolean().optional();

export const rulesSchema = z.object({
    veto: z.enum(["block", "again"]),
    measuring: flag,
    xLevels: flag,
    xRadar: flag,
    xThermometer: flag,
    xPhotos: flag,
    xOnce: flag,
    xNo: flag,
    xVeto: flag,
    xCurses: flag,
    picks: z.record(z.boolean()).optional(),
    regional: z
        .record(
            z.object({
                on: z.boolean(),
                picks: z.record(z.boolean()).optional(),
            }),
        )
        .optional(),
    photos: z
        .object({
            picked: z.record(z.boolean()).optional(),
            custom: z
                .array(
                    z.object({
                        id: z.string().min(1).max(80),
                        name: z.string().trim().min(1).max(80),
                        must: z.string().max(300).optional(),
                    }),
                )
                .max(MAX_CUSTOM_PHOTOS)
                .optional(),
        })
        .optional(),
    undoSeconds: z.number().int().min(0).max(600).optional(),
    minutes,
    photoMinutes: minutes,
    clockStops: flag,
    noTimer: flag,
    noCards: flag,
    lateResume: flag,
    queueGap: flag,
    paste: flag,
    randomizeSame: flag,
    randomizeTime: z.enum(["new", "rest"]).optional(),
    edge: z.enum(["inside", "zone"]).optional(),
    distances: z
        .object({ radius: distances, thermometer: distances })
        .optional(),
    longRadars: flag,
    freeThermometer: flag,
    tentacles: z.enum(["none", "near", "both"]).optional(),
    tentacleNear: distance.optional(),
    tentacleFar: distance.optional(),
    smallTentacles: flag,
    freeRadar: flag,
    extras: flag,
    rests: z
        .array(
            z
                .object({
                    from: z.string(),
                    to: z.string(),
                    zone: z.string().max(60).optional(),
                })
                .refine(isRest),
        )
        .max(MAX_RESTS)
        .optional(),
    cardsOff: z.array(z.string().max(80)).max(200).optional(),
    appCards: z
        .object({
            sets: z.array(z.enum(["expansion", "area"])).optional(),
            balanced: flag,
        })
        .optional(),
});

const contentSchema = z.object({
    size: z.enum(["small", "medium", "large"]),
    edition: z.enum(["metric", "imperial"]),
    radius: z.object({
        value: z.number().min(0).finite().max(100_000),
        unit: units,
    }),
    /** 0: as usual for the size of the game. */
    hidingMinutes: z.number().int().min(0).max(999),
    rules: rulesSchema,
    deck: z
        .array(
            z.object({
                number: z.string().min(1).max(40),
                name: z.string().min(1).max(200),
                task: z.string().max(5000),
                minutes: z.number().positive().finite().optional(),
                blocks: z.boolean().optional(),
                card: z.string().max(80).optional(),
            }),
        )
        .max(500),
});

const MAX_NAME = 40;
const named = z.object({ name: z.string().trim().min(1).max(MAX_NAME) });
const setSchema = contentSchema.merge(named);

export type RuleContent = z.infer<typeof contentSchema>;
export type RuleSet = z.infer<typeof setSchema>;

/** By name, which is unique. */
export const ruleSets = persistentAtom<RuleSet[]>("ruleSets", [], {
    encode: JSON.stringify,
    decode: (text) => {
        try {
            // One which can't be read must not take the others along
            return (JSON.parse(text) as unknown[]).flatMap(
                (x) => setSchema.safeParse(x).data ?? [],
            );
        } catch {
            return [];
        }
    },
});

/** The rules as they are now. */
export const rulesNow = computed(
    [
        sizeNow,
        edition,
        hidingRadius,
        hidingRadiusUnits,
        roundPlan,
        houseRules,
        curseDeck,
    ],
    (size, chosen, value, unit, plan, rules, deck): RuleContent => {
        // What held for the questions of this game is not a rule
        const { minutesBefore, restsBefore, ...own } = rules;
        void minutesBefore;
        void restsBefore;
        return structuredClone({
            size,
            edition: chosen ?? "metric",
            radius: { value, unit },
            hidingMinutes: plan?.minutes ?? 0,
            rules: own,
            deck: deck?.cards ?? [],
        });
    },
);

const same = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);
const isNamed = (name: string) => (set: RuleSet) =>
    set.name.toLowerCase() === name.trim().toLowerCase();

const keep = (set: RuleSet) =>
    ruleSets.set(
        [...ruleSets.get().filter((x) => !isNamed(set.name)(x)), set].sort(
            (a, b) => a.name.localeCompare(b.name),
        ),
    );

/**
 * Keeps the rules of now; a set with the same name is replaced. False when they
 * could not be read again, such as with a card far too long.
 */
export const saveRuleSet = (name: string) => {
    const set = setSchema.safeParse({
        ...rulesNow.get(),
        name: name.trim().slice(0, MAX_NAME),
    }).data;
    if (set) keep(set);
    return !!set;
};

export const deleteRuleSet = (name: string) =>
    ruleSets.set(ruleSets.get().filter((x) => !isNamed(name)(x)));

/* As text */

const KIND = "jetlag-rules";

export const ruleSetText = (set: RuleSet) =>
    JSON.stringify({ kind: KIND, version: 1, ...set }, null, 1);

/** Throws an error whose message is for people. */
export const parseRuleSet = (text: string): RuleSet => {
    // A messenger may put words around it
    const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
    let data: any;
    try {
        data = JSON.parse(json);
    } catch {
        throw new Error("This holds no saved rules, or only a part of them.");
    }
    if (data?.kind !== KIND) {
        throw new Error("These are not saved rules.");
    }
    if (data.version !== 1) {
        throw new Error("Saved by a newer version. Reload the app first.");
    }
    const result = setSchema.safeParse(data);
    if (!result.success) throw new Error("These rules are damaged.");
    return result.data;
};

/** Adds it to the saved ones, and returns it under the name it got. */
export const importRuleSet = (text: string): RuleSet => {
    const set = parseRuleSet(text);
    let name = set.name;
    for (let i = 2; ; i++) {
        const other = ruleSets.get().find(isNamed(name));
        if (!other) break;
        if (same({ ...other, name: "" }, { ...set, name: "" })) return other;
        name = `${set.name.slice(0, MAX_NAME - 4)} ${i}`;
    }
    const made = { ...set, name };
    keep(made);
    return made;
};

/* Using one */

/** Lists keep the order in which they were made, which is no difference. */
const inOrder = ({ rules, deck }: RuleContent) => {
    const { custom } = rules.photos ?? {};
    return {
        rules: custom
            ? {
                  ...rules,
                  photos: { ...rules.photos, custom: _.sortBy(custom, "id") },
              }
            : rules,
        deck: [...deck].sort(byNumber),
    };
};

/** For people: "Undo time is now 15 s", one for each thing which changes. */
export const ruleSetChanges = (set: RuleContent, now = rulesNow.get()) => {
    const area = readGameArea();
    const stations = readStations();
    const locked = isLocked.get();
    const text = (x: RuleContent) => {
        const { rules, deck } = inOrder(x);
        return setupText({
            area,
            stations: {
                ...stations,
                hidingRadius: x.radius.value,
                hidingRadiusUnits: x.radius.unit,
            },
            size: x.size,
            edition: x.edition,
            // The hiding time of a running game is over or runs already
            hidingMinutes: locked
                ? 0
                : hidingMinutesOf(
                      { minutes: x.hidingMinutes } as Parameters<
                          typeof hidingMinutesOf
                      >[0],
                      x.size,
                  ),
            rules,
            deck: deck.length ? { cards: deck, by: "", at: 0 } : null,
        });
    };
    return setupSentences(text(now), text(set));
};

/** What holds where a rule is absent. */
const USUAL = {
    veto: "block",
    measuring: true,
    xLevels: undefined,
    xRadar: undefined,
    xThermometer: undefined,
    xPhotos: undefined,
    xOnce: undefined,
    xNo: undefined,
    xVeto: undefined,
    xCurses: undefined,
    picks: undefined,
    regional: undefined,
    undoSeconds: UNDO_SECONDS,
    minutes: undefined,
    photoMinutes: undefined,
    clockStops: true,
    noTimer: false,
    noCards: false,
    lateResume: true,
    queueGap: true,
    paste: false,
    randomizeSame: true,
    randomizeTime: "new",
    edge: "inside",
    longRadars: false,
    freeThermometer: false,
    tentacles: undefined,
    tentacleNear: undefined,
    tentacleFar: undefined,
    smallTentacles: false,
    freeRadar: true,
    extras: true,
    rests: undefined,
    cardsOff: undefined,
    appCards: undefined,
} satisfies Omit<HouseRules, "photos" | "distances">;

const changeTo = (
    set: Omit<RuleContent, "rules"> & { rules: HouseRules },
): SetupChange => {
    const now = rulesNow.get();
    const records: Record<string, unknown> = {};
    const sized = set.size !== now.size || set.edition !== now.edition;
    if (sized) Object.assign(records, { size: set.size, edition: set.edition });
    // A new size brings its usual radius
    if (sized || !same(set.radius, now.radius)) records.radius = set.radius;
    const rules = Object.fromEntries(
        (Object.keys(USUAL) as (keyof typeof USUAL)[])
            .filter(
                (k) =>
                    !same(set.rules[k] ?? USUAL[k], now.rules[k] ?? USUAL[k]),
            )
            // Travels as JSON, where null stands for "as in the rulebook"
            .map((k) => [k, set.rules[k] ?? null]),
    );
    if (Object.keys(rules).length) records.rules = rules;
    const photos = photoDelta(now.rules.photos, set.rules.photos ?? {});
    if (photos) records.photos = photos;
    if (!same(set.rules.distances ?? {}, now.rules.distances ?? {})) {
        records.distances = {
            radius: set.rules.distances?.radius ?? null,
            thermometer: set.rules.distances?.thermometer ?? null,
        };
    }
    const deck = deckDelta(now.deck, set.deck);
    if (deck) records.deck = deck;
    return { records };
};

/** One of the three sets at once, or asks the other side during a game. */
export const applyPreset = (preset: Preset) =>
    requestSetup(
        changeTo({
            ...rulesNow.get(),
            rules: withPreset(rulesNow.get().rules, preset),
        }),
        `Rules: ${PRESET_NAMES[preset]}`,
    );

const SHOWN = 6;

/** Puts it into effect, or asks the other side during a game. */
export const applyRuleSet = (set: RuleSet): "changed" | "asked" | "same" => {
    const changes = ruleSetChanges(set);
    if (!changes.length) return "same";
    const more = changes.length - SHOWN;
    const label = `Rules “${set.name}”: ${changes.slice(0, SHOWN).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
    const plan = roundPlan.get()?.minutes ?? 0;
    const locked = isLocked.get();
    const result = requestSetup(changeTo(set), label);
    if (!locked && plan !== set.hidingMinutes) {
        writePlan({ minutes: set.hidingMinutes });
    }
    return result;
};
