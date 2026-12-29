/**
 * Changes to the game area, stations and settings which both sides agree on.
 * What can cross another change travels as what was done, not as the result,
 * so that agreeing keeps what others changed meanwhile.
 */
import { applyEdition, applyGameSize } from "@/lib/applyEdition";
import {
    customStations,
    disabledStations,
    displayHidingZonesOptions,
    hidingRadius,
    hidingRadiusUnits,
    includeDefaultStations,
    questions,
    useCustomStations,
} from "@/lib/context";
import { type Distance, edition, gameSize } from "@/lib/edition";
import {
    applyGameArea,
    applyStations,
    type GameArea,
    parseGameArea,
    parseStations,
    type StationSettings,
} from "@/lib/share/mapState";
import { room } from "@/lib/share/roomSession";
import { areaLabel, DRAWN_AREA } from "@/maps/lakeConstance";

import { changeHouseRules, setAnswerTimes } from "./clock";
import type { DeckCard } from "./curses";
import { gameClock, houseRules, records, writeRecords } from "./ledger";
import {
    clockToKeep,
    type CurseDeck,
    type CustomPhoto,
    type PhotoSettings,
    type SetupChange,
} from "./model";
import {
    EXPERT_PHOTOS,
    MAX_CUSTOM_PHOTOS,
    ownPhotos,
    PHOTO_RULES,
} from "./photoRules";

export interface PhotoDelta {
    /** "As in the rulebook": earlier switches go. */
    reset?: boolean;
    picked?: Record<string, boolean>;
    upsert?: CustomPhoto[];
    remove?: string[];
}

export interface DeckDelta {
    upsert?: DeckCard[];
    /** Numbers of cards. */
    remove?: string[];
}

export interface StationDelta {
    add?: StationSettings["customStations"];
    /** Ids of own stations. */
    remove?: string[];
    zoneOptions?: string[];
    useCustomStations?: boolean;
    includeDefaultStations?: boolean;
}

const isObject = (value: unknown): value is Record<string, any> =>
    !!value && typeof value === "object" && !Array.isArray(value);
const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);
const same = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);

/** What was done to get from one list to the other; by `id`. */
const listDelta = <T>(before: T[], after: T[], id: (x: T) => string) => ({
    upsert: after.filter(
        (x) =>
            !same(
                before.find((b) => id(b) === id(x)),
                x,
            ),
    ),
    remove: before.map(id).filter((key) => !after.some((x) => id(x) === key)),
});

const applyList = <T>(
    current: T[],
    { upsert, remove }: { upsert?: unknown; remove?: unknown },
    id: (x: T) => string,
    valid: (x: any) => boolean,
) => {
    const gone = new Set(list(remove));
    const next = current.filter((x) => !gone.has(id(x)));
    for (const item of list(upsert).filter(valid) as T[]) {
        const at = next.findIndex((x) => id(x) === id(item));
        if (at < 0) next.push(item);
        else next[at] = item;
    }
    return next;
};

/* Photo questions */

export const photoDelta = (
    before: PhotoSettings | undefined,
    after: PhotoSettings,
): PhotoDelta | null => {
    const was = before?.picked ?? {};
    const is = after.picked ?? {};
    const reset = Object.keys(was).some((id) => !(id in is));
    const picked = Object.fromEntries(
        Object.entries(is).filter(([id, on]) => reset || was[id] !== on),
    );
    const { upsert, remove } = listDelta(
        before?.custom ?? [],
        after.custom ?? [],
        (p) => p.id,
    );
    const delta: PhotoDelta = {
        ...(reset && { reset }),
        ...(Object.keys(picked).length && { picked }),
        ...(upsert.length && { upsert }),
        ...(remove.length && { remove }),
    };
    return Object.keys(delta).length ? delta : null;
};

export const applyPhotoDelta = (
    current: PhotoSettings | undefined,
    delta: unknown,
): PhotoSettings | undefined => {
    if (!isObject(delta)) return current;
    const picked = {
        ...(delta.reset === true ? {} : current?.picked),
        ...Object.fromEntries(
            Object.entries(isObject(delta.picked) ? delta.picked : {}).filter(
                ([, on]) => typeof on === "boolean",
            ),
        ),
    };
    const custom = applyList<CustomPhoto>(
        current?.custom ?? [],
        delta,
        (p) => p.id,
        (p) => typeof p?.id === "string" && typeof p.name === "string",
    ).slice(0, MAX_CUSTOM_PHOTOS);
    return { picked, custom };
};

/** "Photo questions: add “A bench”, stop “Tallest building”". */
export const photoText = (
    before: PhotoSettings | undefined,
    delta: PhotoDelta,
) => {
    const own = before?.custom ?? [];
    const rules = [
        ...PHOTO_RULES,
        ...EXPERT_PHOTOS,
        ...ownPhotos({ custom: [...own, ...(delta.upsert ?? [])] }),
    ];
    const name = (id: string) =>
        `“${[...rules].reverse().find((r) => r.id === id)?.name ?? id}”`;
    const some = (verb: string, ids: string[]) =>
        !ids.length
            ? []
            : ids.length > 3
              ? [`${verb} ${ids.length} questions`]
              : [`${verb} ${ids.map(name).join(", ")}`];
    const added = (delta.upsert ?? []).map((p) => p.id);
    const known = new Set(own.map((p) => p.id));
    const switched = (on: boolean) =>
        Object.entries(delta.picked ?? {})
            .filter(([id, is]) => is === on && !added.includes(id))
            .map(([id]) => id);
    return `Photo questions: ${[
        ...(delta.reset ? ["as in the rulebook"] : []),
        ...some(
            "add",
            added.filter((id) => !known.has(id)),
        ),
        ...some(
            "change",
            added.filter((id) => known.has(id)),
        ),
        ...some("delete", delta.remove ?? []),
        ...some("use", switched(true)),
        ...some("stop", switched(false)),
    ].join(", ")}`;
};

/* Numbered curse cards */

export const byNumber = (a: DeckCard, b: DeckCard) =>
    a.number.localeCompare(b.number, undefined, { numeric: true });

export const deckDelta = (
    before: DeckCard[],
    after: DeckCard[],
): DeckDelta | null => {
    const { upsert, remove } = listDelta(before, after, (c) => c.number);
    return upsert.length || remove.length ? { upsert, remove } : null;
};

export const applyDeckDelta = (current: DeckCard[], delta: unknown) =>
    isObject(delta)
        ? applyList<DeckCard>(
              current,
              delta,
              (c) => c.number,
              (c) =>
                  typeof c?.number === "string" && typeof c.name === "string",
          ).sort(byNumber)
        : current;

export const deckText = (before: DeckCard[], { upsert, remove }: DeckDelta) => {
    const known = new Set(before.map((c) => c.number));
    const added = (upsert ?? []).filter((c) => !known.has(c.number)).length;
    const changed = (upsert ?? []).length - added;
    return `Curse cards: ${[
        added && `add ${added}`,
        changed && `change ${changed}`,
        remove?.length && `remove ${remove.length}`,
    ]
        .filter(Boolean)
        .join(", ")}`;
};

/* Game area, radius, size */

const areaName = ({ location, additionalLocations, polygon }: GameArea) => {
    if (polygon) {
        const label = areaLabel(polygon);
        return label === DRAWN_AREA ? "drawn area" : label;
    }
    const names = (added: boolean) =>
        additionalLocations
            .filter((x) => x.added === added)
            .map((x) => x.location.properties.name);
    const out = names(false);
    return (
        [location?.properties.name, ...names(true)].join(" + ") +
        (out.length ? ` without ${out.join(", ")}` : "")
    );
};

/** A drawn area has no place to name. */
export const areaText = (before: GameArea, after: GameArea) =>
    `Game area: ${areaName(before)} to ${areaName(after)}`;

export const radiusText = (value: number, unit: Distance["unit"]) =>
    unit === "miles"
        ? `${value} mi`
        : unit === "meters"
          ? `${value} m`
          : value < 1
            ? `${Math.round(value * 1000)} m`
            : `${value} km`;

/* Agreed */

const applyArea = (value: unknown) => {
    if (!isObject(value)) return;
    try {
        applyGameArea(parseGameArea(value.area));
        // The map is drawn anew; what was asked stays
        questions.set([...questions.get()]);
    } catch {
        // Unusable: the area stays as it is
    }
    if (isObject(value.stations)) applyStations(parseStations(value.stations));
};

const applySize = (size: unknown, chosen: unknown) => {
    const nextSize = ["small", "medium", "large"].includes(size as string)
        ? (size as typeof gameSize.value & string)
        : gameSize.get();
    const before = edition.get() ?? "metric";
    const nextEdition =
        chosen === "metric" || chosen === "imperial" ? chosen : before;
    const clock = gameClock.get();
    writeRecords(
        {
            // Without a room nothing reads it, and a later one must not
            ...(room.get() && {
                "q:size": { size: nextSize, edition: nextEdition },
            }),
            // A running round keeps its own
            ...(clock &&
                clock.foundAt === null && {
                    "q:game": clockToKeep({ ...clock, size: nextSize }),
                }),
        },
        { soon: true },
    );
    if (nextEdition !== before) {
        gameSize.set(nextSize);
        applyEdition(nextEdition);
    } else applyGameSize(nextSize);
};

const applyStationDelta = (delta: unknown) => {
    if (!isObject(delta)) return;
    const added = parseStations({ customStations: delta.add }).customStations;
    if (
        added.length &&
        !useCustomStations.get() &&
        typeof delta.useCustomStations !== "boolean"
    ) {
        // The map's stations stay
        includeDefaultStations.set(true);
        useCustomStations.set(true);
    }
    const gone = list(delta.remove).map(String);
    customStations.set(
        applyList(
            customStations.get(),
            { upsert: added, remove: gone },
            (s) => String(s.id),
            () => true,
        ),
    );
    disabledStations.set(
        disabledStations.get().filter((id) => !gone.includes(id)),
    );
    if (Array.isArray(delta.zoneOptions)) {
        displayHidingZonesOptions.set(delta.zoneOptions.map(String));
    }
    for (const [store, value] of [
        [useCustomStations, delta.useCustomStations],
        [includeDefaultStations, delta.includeDefaultStations],
    ] as const) {
        if (typeof value === "boolean") store.set(value);
    }
};

const applyRecords = (change: Record<string, unknown>) => {
    const { photos, distances, deck, radius } = change;
    if (change.size !== undefined || change.edition !== undefined) {
        applySize(change.size, change.edition);
    }
    // After the size, which sets its usual radius
    if (
        isObject(radius) &&
        Number.isFinite(radius.value) &&
        radius.value >= 0
    ) {
        hidingRadius.set(radius.value);
        if (["meters", "kilometers", "miles"].includes(radius.unit)) {
            hidingRadiusUnits.set(radius.unit);
        }
    }
    if (isObject(change.rules)) {
        // Records travel as JSON: null stands for "as in the rulebook".
        // Questions asked before keep the time they had
        setAnswerTimes(
            Object.fromEntries(
                Object.entries(change.rules).map(([k, v]) => [
                    k,
                    v ?? undefined,
                ]),
            ),
        );
    }
    if (photos !== undefined) {
        changeHouseRules({
            photos: applyPhotoDelta(houseRules.get().photos, photos),
        });
    }
    if (isObject(distances)) {
        const next: Record<string, Distance[]> = {
            ...houseRules.get().distances,
        };
        for (const kind of ["radius", "thermometer"]) {
            const value = distances[kind];
            if (value === null) delete next[kind];
            else if (Array.isArray(value)) next[kind] = value;
        }
        changeHouseRules({
            distances: Object.keys(next).length ? next : undefined,
        });
    }
    if (deck !== undefined) {
        const old = records.get()["q:deck"] as CurseDeck | undefined;
        const cards = applyDeckDelta(old?.cards ?? [], deck);
        writeRecords(
            {
                "q:deck": cards.length
                    ? {
                          cards,
                          by: room.get()?.name ?? "",
                          at: Date.now(),
                      }
                    : null,
            },
            { soon: true },
        );
    }
    applyStationDelta(change.stationSettings);
    const raw = Object.entries(change).filter(([key]) => key.startsWith("q:"));
    if (raw.length) writeRecords(Object.fromEntries(raw), { soon: true });
};

/** Puts an agreed change into effect on this phone; the room spreads it. */
export const applySetup = ({ area, records: change }: SetupChange) => {
    if (area !== undefined) applyArea(area);
    if (change) applyRecords(change);
};
