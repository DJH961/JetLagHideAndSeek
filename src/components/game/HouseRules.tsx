import { useStore } from "@nanostores/react";
import { type FormEvent, Fragment, type ReactNode, useState } from "react";

import { CurseChoice } from "@/components/curses/CurseChoice";
import { CurseDeckSetup } from "@/components/curses/CurseDeck";
import { DeckRules } from "@/components/deck/DeckRules";
import {
    actionClass,
    boxClass,
    checkClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import {
    Blend,
    Camera,
    ClipboardPaste,
    CloudSun,
    type LucideIcon,
    MapPin,
    Pencil,
    Plus,
    Radar as RadarIcon,
    Ruler,
    Thermometer as ThermometerIcon,
    Trash2,
    Waypoints,
} from "@/components/icons";
import { ChoiceRow } from "@/components/tabs/ChoiceRow";
import { Fold, Heading, Row, Rows, SwitchRow } from "@/components/tabs/parts";
import { Segmented } from "@/components/ui/segmented";
import { zoneNoun } from "@/lib/areas";
import { mapGeoLocation, polyGeoJSON } from "@/lib/context";
import { type Distance, edition, type GameSize } from "@/lib/edition";
import { gameMiddle, levelsToSwitch } from "@/lib/game/catalog";
import { curseGroups, cursesText } from "@/lib/game/curseGroups";
import {
    type DistanceKind,
    distancesChange,
    distanceText,
    metres,
    sortDistances,
    standardDistances,
} from "@/lib/game/flow";
import { curseDeck, houseRules, sizeNow } from "@/lib/game/ledger";
import { type HouseRules as Rules, UNDO_SECONDS } from "@/lib/game/model";
import {
    bookPhotos,
    customPhoto,
    isInPlay,
    MAX_CUSTOM_PHOTOS,
    ownPhotos,
    type PhotoRule,
} from "@/lib/game/photoRules";
import { proposals, proposePhotos } from "@/lib/game/proposals";
import { regionHere, regionOf, switchRegion } from "@/lib/game/regionalGame";
import { requestRules, requestSetup } from "@/lib/game/requests";
import {
    changedChoices,
    choicesOf,
    CUSTOM_CHOICES,
    LENGTH_COMPARE,
    LEVEL_CHOICES,
    type ListId,
    localChoices,
    otherLocalChoices,
    othersOf,
    pickQuestions,
    type QuestionKind,
    regionalChoices,
    standardQuestions,
    SWITCHES,
    type SwitchId,
    switchQuestion,
    tentaclesOf,
} from "@/lib/game/ruleChoices";
import {
    answerMinutes,
    freeDistance,
    hasShortList,
    isAsked,
    regionOn,
    tentacleDistances,
    type TentacleLevel,
    tentacleLevel,
    tentacleSetting,
    tentacleText,
} from "@/lib/game/rules";
import { RULE_GROUPS, ruleGroups } from "@/lib/game/ruleSummary";
import { applyPhotoDelta } from "@/lib/game/setupChange";
import { openSetupPage, type SetupPage } from "@/lib/gameTab";
import { openPage } from "@/lib/panelPages";
import { cn } from "@/lib/utils";

import { Rests } from "./Rests";
import { SavedRules } from "./SavedRules";

const VETO_HINT: Record<Rules["veto"], string> = {
    block: "A vetoed question is out for the round.",
    again: "It can be asked again at double cost, as in the rulebook.",
};

/** Opens the list of photo questions in the set-up. */
export const choosePhotos = () => openSetupPage("photos");

const GROUPS: [GameSize, string][] = [
    ["small", "Every game"],
    ["medium", "Medium and large games"],
    ["large", "Large games"],
];

/** The smallest game in which the rulebook has it. */
const groupOf = (rule: PhotoRule) => rule.sizes[0];

const PhotoChoice = () => {
    const rules = useStore(houseRules);
    const size = useStore(sizeNow);
    const draft = useStore(proposals).photos;
    /** As it would be, with what was not asked for yet. */
    const photos = applyPhotoDelta(rules.photos, draft?.change.records?.photos);
    const [name, setName] = useState("");
    const [must, setMust] = useState("");
    /** The id of the own question being changed. */
    const [editing, setEditing] = useState<string | null>(null);
    const own = ownPhotos(photos);
    const full = editing === null && own.length >= MAX_CUSTOM_PHOTOS;
    const local = useLocalChoices("photo");

    const save = (change: Partial<NonNullable<Rules["photos"]>>) =>
        proposePhotos({ ...photos, ...change });
    const pick = (list: PhotoRule[], on: boolean) =>
        save({
            picked: {
                ...photos?.picked,
                ...Object.fromEntries(list.map((rule) => [rule.id, on])),
            },
        });
    const reset = () => {
        setEditing(null);
        setName("");
        setMust("");
    };
    const edit = (id: string) => {
        const found = photos?.custom?.find((x) => x.id === id);
        if (!found) return;
        setEditing(id);
        setName(found.name);
        setMust(found.must ?? "");
    };
    const add = (event: FormEvent) => {
        event.preventDefault();
        if (!name.trim() || full) return;
        const custom = photos?.custom ?? [];
        const made = customPhoto(name, must);
        save({
            custom:
                editing === null
                    ? [...custom, made]
                    : custom.map((x) =>
                          x.id === editing ? { ...made, id: x.id } : x,
                      ),
        });
        reset();
    };
    const remove = (id: string) => {
        if (id === editing) reset();
        save({ custom: (photos?.custom ?? []).filter((x) => x.id !== id) });
    };

    const box = (rule: PhotoRule) => (
        <label key={rule.id} className={cn(checkClass, "min-w-0 flex-1")}>
            <input
                type="checkbox"
                className={boxClass}
                checked={isInPlay(rule, size, photos, rules.xPhotos)}
                onChange={(e) => pick([rule], e.target.checked)}
            />
            <span className="min-w-0 break-words py-1">{rule.name}</span>
        </label>
    );

    return (
        <div className="flex flex-col gap-4 px-4 py-3">
            <div className="flex gap-2 [&>button]:flex-1">
                <button
                    type="button"
                    className={actionClass}
                    onClick={() =>
                        pick([...bookPhotos(rules.xPhotos), ...own], true)
                    }
                >
                    Use all
                </button>
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => save({ picked: {} })}
                >
                    The usual ones
                </button>
            </div>
            <div>
                <h4 className="font-show text-[12px] text-muted-foreground">
                    Your own
                </h4>
                {own.map((rule) => (
                    <div key={rule.id} className="flex items-center gap-2">
                        {box(rule)}
                        <button
                            type="button"
                            aria-label={`Change ${rule.name}`}
                            className="flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() => edit(rule.id)}
                        >
                            <Pencil aria-hidden className="size-4" />
                        </button>
                        <button
                            type="button"
                            aria-label={`Delete ${rule.name}`}
                            className="flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() => remove(rule.id)}
                        >
                            <Trash2 aria-hidden className="size-4" />
                        </button>
                    </div>
                ))}
                <form className="flex flex-col gap-2 pt-1" onSubmit={add}>
                    <input
                        className={inputClass}
                        aria-label="New photo question"
                        placeholder="New photo question"
                        maxLength={80}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                    />
                    <div className="flex gap-2">
                        <input
                            className={inputClass}
                            aria-label="What it must show"
                            placeholder="What it must show (optional)"
                            maxLength={300}
                            value={must}
                            onChange={(e) => setMust(e.target.value)}
                        />
                        <button
                            type="submit"
                            className={cn(primaryClass, "shrink-0")}
                            disabled={!name.trim() || full}
                        >
                            {editing === null && (
                                <Plus aria-hidden className="size-4" />
                            )}
                            {editing === null ? "Add" : "Save"}
                        </button>
                        {editing !== null && (
                            <button
                                type="button"
                                className={cn(actionClass, "shrink-0")}
                                onClick={reset}
                            >
                                Cancel
                            </button>
                        )}
                    </div>
                    {full && (
                        <p className="text-[13px]">
                            {MAX_CUSTOM_PHOTOS} are the most. Delete one first.
                        </p>
                    )}
                </form>
            </div>
            {GROUPS.map(([group, title]) => (
                <div key={group}>
                    <h4 className="text-[13px] font-semibold text-muted-foreground">
                        {title}
                    </h4>
                    {bookPhotos(rules.xPhotos)
                        .filter((r) => groupOf(r) === group)
                        .map(box)}
                    {group === "small" &&
                        local.map(({ subject, name }) => (
                            <label key={subject} className={checkClass}>
                                <input
                                    type="checkbox"
                                    className={boxClass}
                                    checked={isAsked(subject, rules)}
                                    onChange={(e) =>
                                        requestRules(
                                            switchQuestion(
                                                subject,
                                                e.target.checked,
                                                rules,
                                            ),
                                            `${name} (photo): ${onOff(e.target.checked)}`,
                                        )
                                    }
                                />
                                <span className="min-w-0 break-words py-1">
                                    {name}
                                </span>
                            </label>
                        ))}
                </div>
            ))}
            <div>
                <h4 className="font-show text-[12px] text-muted-foreground">
                    {rules.xPhotos
                        ? "More, from the usual list"
                        : "More, from the other list"}
                </h4>
                {bookPhotos(!rules.xPhotos).map(box)}
            </div>
        </div>
    );
};

/** Saved when left, so that typing "15" does not set 1 minute first. */
const MinutesInput = ({
    label,
    value,
    onChange,
}: {
    label: string;
    value: number;
    onChange: (value: number) => void;
}) => (
    <label className="min-w-0 flex-1 text-[13px] text-muted-foreground">
        {label}
        <input
            key={value}
            type="number"
            inputMode="numeric"
            min={1}
            max={60}
            className={inputClass}
            defaultValue={value}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            onBlur={(e) => {
                const typed = Math.round(Number(e.target.value));
                const next = Math.min(60, Math.max(1, typed || value));
                // Stays until the change is made, or agreed to
                e.target.value = String(value);
                if (next !== value) onChange(next);
            }}
        />
    </label>
);

const AnswerTimeRow = () => {
    const rules = useStore(houseRules);
    const size = useStore(sizeNow);
    const changed =
        rules.minutes !== undefined || rules.photoMinutes !== undefined;
    return (
        <div className="px-4 py-2">
            <p className="text-[15px]">Time to answer, in minutes</p>
            <div className="flex items-end gap-2">
                <MinutesInput
                    label="Questions"
                    value={answerMinutes("radius", size, rules)}
                    onChange={(minutes) =>
                        requestRules(
                            { minutes },
                            `Time to answer: ${minutes} min`,
                        )
                    }
                />
                <MinutesInput
                    label="Photos"
                    value={answerMinutes("photo", size, rules)}
                    onChange={(photoMinutes) =>
                        requestRules(
                            { photoMinutes },
                            `Time for photos: ${photoMinutes} min`,
                        )
                    }
                />
                {changed && (
                    <button
                        type="button"
                        className={cn(actionClass, "shrink-0")}
                        onClick={() =>
                            requestRules(
                                {
                                    minutes: undefined,
                                    photoMinutes: undefined,
                                },
                                "Time to answer: as in the rulebook",
                            )
                        }
                    >
                        Rulebook
                    </button>
                )}
            </div>
        </div>
    );
};

const onOff = (on: boolean) => (on ? "on" : "off");

const UNIT_NAMES = { meters: "m", kilometers: "km", miles: "mi" } as const;

const chipClass =
    "h-11 min-w-14 rounded-md border px-2 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** The distances which can be asked: the standard ones and own ones. */
const Distances = ({ kind, title }: { kind: DistanceKind; title: string }) => {
    const rules = useStore(houseRules);
    const size = useStore(sizeNow);
    const chosenEdition = useStore(edition) ?? "metric";
    const [value, setValue] = useState("");
    const [unit, setUnit] = useState<Distance["unit"]>(
        chosenEdition === "metric" ? "kilometers" : "miles",
    );
    const standard = standardDistances(
        kind,
        chosenEdition,
        size,
        hasShortList(kind, rules),
    );
    const list = rules.distances?.[kind] ?? standard;
    const has = (d: Distance) => list.some((x) => metres(x) === metres(d));
    const all = sortDistances([...standard, ...list]);
    // This kind only, so that a change to the other one survives
    const save = (next: Distance[], label: string) =>
        requestSetup(
            {
                records: {
                    distances: {
                        [kind]:
                            distancesChange(
                                houseRules.get(),
                                kind,
                                next,
                                standard,
                            )?.[kind] ?? null,
                    },
                },
            },
            `${title}: ${label}`,
        );
    const add = (event: FormEvent) => {
        event.preventDefault();
        const added = { value: Number(value.replace(",", ".")), unit };
        if (!(added.value > 0) || has(added)) return;
        save([...list, added], `add ${distanceText(added)}`);
        setValue("");
    };
    const listRule = kind === "radius" ? "xRadar" : "xThermometer";
    const own = !!rules.distances?.[kind];
    return (
        <>
            <ChoiceRow
                title="Sizes to choose from"
                hint={own ? "Now your own list" : undefined}
                value={own ? null : rules[listRule] ? "short" : "usual"}
                options={[
                    { value: "usual", label: "Usual" },
                    { value: "short", label: "Short" },
                ]}
                onChange={(value) =>
                    requestSetup(
                        {
                            records: {
                                rules: {
                                    [listRule]: value === "short" || null,
                                },
                                distances: { [kind]: null },
                            },
                        },
                        `${title}: the ${value} list`,
                    )
                }
            />
            <div className="flex flex-col gap-2 px-4 py-3">
                <div className="flex flex-wrap gap-1.5">
                    {all.map((d) => (
                        <button
                            key={metres(d)}
                            type="button"
                            aria-pressed={has(d)}
                            className={cn(
                                chipClass,
                                has(d)
                                    ? "border-primary bg-primary font-semibold text-primary-foreground"
                                    : "border-input",
                            )}
                            onClick={() =>
                                save(
                                    has(d)
                                        ? list.filter(
                                              (x) => metres(x) !== metres(d),
                                          )
                                        : [...list, d],
                                    `${distanceText(d)} ${onOff(!has(d))}`,
                                )
                            }
                        >
                            {distanceText(d)}
                        </button>
                    ))}
                </div>
                <form className="flex gap-2" onSubmit={add}>
                    <input
                        className={inputClass}
                        aria-label={`Own distance for ${title}`}
                        placeholder="Own distance"
                        inputMode="decimal"
                        value={value}
                        onChange={(e) => setValue(e.target.value)}
                    />
                    <select
                        aria-label="Unit"
                        className={cn(inputClass, "w-20 shrink-0")}
                        value={unit}
                        onChange={(e) =>
                            setUnit(e.target.value as Distance["unit"])
                        }
                    >
                        {Object.entries(UNIT_NAMES).map(([id, name]) => (
                            <option key={id} value={id}>
                                {name}
                            </option>
                        ))}
                    </select>
                    <button
                        type="submit"
                        aria-label="Add distance"
                        className={cn(primaryClass, "shrink-0")}
                        disabled={!value.trim()}
                    >
                        <Plus aria-hidden className="size-4" />
                    </button>
                </form>
            </div>
        </>
    );
};

/** The longest which saved rules can hold. */
const MAX_DISTANCE = 100_000;

/**
 * One distance of its own unit. Saved when left, or with a new unit, so that
 * both together are one change.
 */
const DistanceInput = ({
    label,
    name,
    value,
    onChange,
}: {
    label: string;
    /** For screen readers, as the label alone is short. */
    name: string;
    value: Distance;
    onChange: (value: Distance) => void;
}) => {
    const [text, setText] = useState(String(value.value));
    const [unit, setUnit] = useState(value.unit);
    const save = (nextUnit: Distance["unit"]) => {
        const typed = Number(text.replace(",", "."));
        const next = {
            value: typed > 0 && typed <= MAX_DISTANCE ? typed : value.value,
            unit: nextUnit,
        };
        // Stays until the change is made, or agreed to
        setText(String(value.value));
        setUnit(value.unit);
        if (next.value !== value.value || next.unit !== value.unit) {
            onChange(next);
        }
    };
    return (
        <div
            role="group"
            aria-label={name}
            className="min-w-32 flex-1 text-[13px] text-muted-foreground"
            onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) save(unit);
            }}
        >
            {label}
            <div className="flex gap-1">
                <input
                    className={inputClass}
                    aria-label={`${name}, number`}
                    inputMode="decimal"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) =>
                        e.key === "Enter" && e.currentTarget.blur()
                    }
                />
                <select
                    aria-label={`${name}, unit`}
                    className={cn(inputClass, "w-16 shrink-0 px-1")}
                    value={unit}
                    onChange={(e) => save(e.target.value as Distance["unit"])}
                >
                    {Object.entries(UNIT_NAMES).map(([id, short]) => (
                        <option key={id} value={id}>
                            {short}
                        </option>
                    ))}
                </select>
            </div>
        </div>
    );
};

const RuleSwitch = ({ id }: { id: SwitchId }) => {
    const rules = useStore(houseRules);
    const { name, hint } = SWITCHES[id];
    return (
        <SwitchRow
            title={name}
            hint={hint}
            checked={rules[id] === true}
            onChange={(on) =>
                requestRules({ [id]: on || undefined }, `${name}: ${onOff(on)}`)
            }
        />
    );
};

/** A usual question which the regional game switches says so. */
const regionHint = (subject: string, rules: Rules) => {
    const pack = regionOf(subject, rules);
    return pack &&
        ![...localChoices(pack), ...otherLocalChoices(pack)].some(
            (x) => x.subject === subject,
        )
        ? `${isAsked(subject, rules) ? "On" : "Off"} for ${pack.name}`
        : undefined;
};

interface Choice {
    subject: string;
    name: string;
    /** Shown in place of the name, which says more. */
    short?: string;
    kind: string;
    hint?: string;
}

/** The questions of one kind made for this place; none without its game. */
const useLocalChoices = (kind: string) => {
    const rules = useStore(houseRules);
    useStore(regionHere);
    const pack = regionOn(rules);
    return pack ? localChoices(pack).filter((x) => x.kind === kind) : [];
};

const Checks = ({ list }: { list: Choice[] }) => {
    const rules = useStore(houseRules);
    useStore(regionHere);
    return list.map(
        ({ subject, name, short, kind, hint = regionHint(subject, rules) }) => (
            <label key={subject} className={cn(checkClass, "px-4")}>
                <input
                    type="checkbox"
                    className={boxClass}
                    checked={isAsked(subject, rules)}
                    onChange={(e) =>
                        requestRules(
                            switchQuestion(subject, e.target.checked, rules),
                            // "Museum" is in more than one kind
                            `${name}${kind === "tentacles" ? " (tentacles)" : ""}: ${onOff(e.target.checked)}`,
                        )
                    }
                />
                <span className="min-w-0 break-words py-1">
                    {short ?? name}
                    {hint && (
                        <span className="block text-[13px] text-muted-foreground">
                            {hint}
                        </span>
                    )}
                </span>
            </label>
        ),
    );
};

/** The questions of one kind, those of the rulebook first. */
const QuestionList = ({ kind }: { kind: QuestionKind }) => {
    const rules = useStore(houseRules);
    const list = choicesOf(kind);
    const local = useLocalChoices(kind);
    const changed = changedChoices(rules).some((x) => x.kind === kind);
    return (
        <>
            {kind !== "weather" && (
                <>
                    <Heading>In the rulebook</Heading>
                    <Rows label="In the rulebook">
                        <Checks list={list.filter((x) => !x.added)} />
                    </Rows>
                    <Heading>More questions</Heading>
                </>
            )}
            <Rows label="More questions">
                <Checks list={[...list.filter((x) => x.added), ...local]} />
            </Rows>
            {changed && kind !== "weather" && (
                <button
                    type="button"
                    className={cn(actionClass, "mx-2")}
                    onClick={() =>
                        requestRules(
                            standardQuestions(kind, rules),
                            `${KINDS[kind]} questions: the usual ones`,
                        )
                    }
                >
                    Back to the usual ones
                </button>
            )}
        </>
    );
};

/** One for each level of division there is at the game area. */
const LevelSwitches = ({ kind }: { kind: "matching" | "measuring" }) => {
    const rules = useStore(houseRules);
    useStore(mapGeoLocation);
    useStore(polyGeoJSON);
    const { lat, lng } = gameMiddle();
    const [open, setOpen] = useState<string | null>(null);
    const levels = levelsToSwitch({ lat, lng }, rules);
    return choicesOf(kind)
        .filter(
            (x) =>
                isAsked(x.subject, rules) &&
                LEVEL_CHOICES.some((y) => y.question === x.subject),
        )
        .map(({ subject, name }) => {
            const list = LEVEL_CHOICES.filter(
                (x) => x.question === subject && levels.includes(x.level),
            ).map((x) => {
                const noun = zoneNoun(lat, lng, x.level);
                return {
                    subject: x.subject,
                    kind,
                    name: `${name}, ${noun}`,
                    short: noun[0].toUpperCase() + noun.slice(1),
                };
            });
            const on = list.filter((x) => isAsked(x.subject, rules)).length;
            return (
                <Fold
                    key={subject}
                    title={`${name}: which levels`}
                    hint={`${on || "None"} of ${list.length} on`}
                    open={open === subject}
                    onToggle={() => setOpen(open === subject ? null : subject)}
                >
                    <Rows label={`${name}: which levels`}>
                        <Checks list={list} />
                    </Rows>
                </Fold>
            );
        });
};

/** Radar or thermometer as a whole; the rest of the page only while it is on. */
const WholeSwitch = ({
    subject,
    title,
    hint,
    children,
}: {
    subject: "radius" | "thermometer";
    title: string;
    hint: string;
    children: ReactNode;
}) => {
    const rules = useStore(houseRules);
    const on = isAsked(subject, rules);
    return (
        <>
            <Rows>
                <SwitchRow
                    strong
                    title={title}
                    hint={hint}
                    checked={on}
                    onChange={(next) =>
                        requestRules(
                            pickQuestions([subject], next, rules),
                            `${title}: ${onOff(next)}`,
                        )
                    }
                />
            </Rows>
            {on && children}
        </>
    );
};

const KINDS = {
    matching: "Matching",
    measuring: "Measuring",
    weather: "Weather",
    tentacles: "Tentacle",
};

const Matching = () => {
    const rules = useStore(houseRules);
    return (
        <>
            <QuestionList kind="matching" />
            <Heading>How they are asked</Heading>
            <Rows label="How they are asked">
                <RuleSwitch id="xLevels" />
                <SwitchRow
                    title="Shorter or longer for station names"
                    hint="Else only whether the names are equally long"
                    disabled={!isAsked("matching:same-length-station", rules)}
                    checked={isAsked(LENGTH_COMPARE, rules)}
                    onChange={(on) =>
                        requestRules(
                            pickQuestions([LENGTH_COMPARE], on, rules),
                            `Shorter or longer for station names: ${onOff(on)}`,
                        )
                    }
                />
            </Rows>
            <LevelSwitches kind="matching" />
        </>
    );
};

const Measuring = () => {
    const on = useStore(houseRules).measuring !== false;
    return (
        <>
            <Rows>
                <SwitchRow
                    strong
                    title="Measuring questions"
                    hint="Are you closer to it than we are?"
                    checked={on}
                    onChange={(next) =>
                        requestRules(
                            { measuring: next ? undefined : false },
                            `Measuring questions: ${onOff(next)}`,
                        )
                    }
                />
            </Rows>
            {on && (
                <>
                    <QuestionList kind="measuring" />
                    <LevelSwitches kind="measuring" />
                </>
            )}
        </>
    );
};

const Weather = () => {
    const rules = useStore(houseRules);
    const all = choicesOf("weather").map((x) => x.subject);
    const on = all.filter((x) => isAsked(x, rules)).length;
    return (
        <>
            <Rows>
                <SwitchRow
                    strong
                    title="All weather questions"
                    hint="Is it higher or lower at your place than at ours? Needs a connection"
                    checked={on === all.length}
                    onChange={(next) =>
                        requestRules(
                            pickQuestions(all, next, rules),
                            `Weather questions: ${onOff(next)}`,
                        )
                    }
                />
            </Rows>
            <QuestionList kind="weather" />
        </>
    );
};

const PhotoList = ({ id }: { id: ListId & "xPhotos" }) => {
    const other = useStore(houseRules)[id] === true;
    return (
        <Rows>
            <ChoiceRow
                title="List"
                hint={
                    other
                        ? "20 others, such as a random place in the zone"
                        : "Those of the rulebook"
                }
                value={other ? "other" : "usual"}
                options={[
                    { value: "usual", label: "Usual" },
                    { value: "other", label: "Other 20" },
                ]}
                onChange={(value) =>
                    requestRules(
                        { [id]: value === "other" || undefined },
                        `Photo questions: ${value === "other" ? "the other 20" : "the usual list"}`,
                    )
                }
            />
        </Rows>
    );
};

const TENTACLE_FIELDS = [
    { reach: "near", rule: "tentacleNear", label: "Small" },
    { reach: "far", rule: "tentacleFar", label: "Large" },
] as const;

/** Which tentacles can be asked, and how far they reach. */
const Tentacles = () => {
    const rules = useStore(houseRules);
    const size = useStore(sizeNow);
    const chosen = useStore(edition) ?? "metric";
    const level = tentacleLevel(size, rules);
    const now = tentacleDistances(chosen, rules);
    const usual = tentacleDistances(chosen, {});
    const fields = TENTACLE_FIELDS.filter(
        ({ reach }) => level === "both" || level === reach,
    );
    const textOf = (tentacles: TentacleLevel) =>
        tentacleText(chosen, size, { ...tentacleSetting(rules), tentacles });
    return (
        <div className="flex flex-col gap-2 px-4 py-3">
            <Segmented
                label="Tentacles"
                value={level}
                options={[
                    { value: "none", label: "None" },
                    { value: "near", label: "Small" },
                    { value: "both", label: "Small & large" },
                ]}
                onChange={(next) => {
                    if (next === level) return;
                    requestRules(
                        {
                            // The one of the game size is the rulebook's
                            tentacles:
                                next === tentacleLevel(size, {})
                                    ? undefined
                                    : next,
                            smallTentacles: undefined,
                        },
                        `Tentacles: ${textOf(next)}`,
                    );
                }}
            />
            {fields.length > 0 && (
                <div className="flex flex-wrap items-end gap-2">
                    {fields.map(({ reach, rule, label }) => (
                        <DistanceInput
                            key={`${reach} ${now[reach].value} ${now[reach].unit}`}
                            label={label}
                            name={`${label} tentacles`}
                            value={now[reach]}
                            onChange={(next) =>
                                requestRules(
                                    {
                                        [rule]:
                                            metres(next) ===
                                            metres(usual[reach])
                                                ? undefined
                                                : next,
                                    },
                                    `${label} tentacles: ${distanceText(next)}`,
                                )
                            }
                        />
                    ))}
                    {fields.some(({ rule }) => rules[rule]) && (
                        <button
                            type="button"
                            className={cn(actionClass, "shrink-0")}
                            onClick={() =>
                                requestRules(
                                    {
                                        tentacleNear: undefined,
                                        tentacleFar: undefined,
                                    },
                                    "Tentacle distances: as in the rulebook",
                                )
                            }
                        >
                            Rulebook
                        </button>
                    )}
                </div>
            )}
        </div>
    );
};

/** The kinds of the other level, which the rulebook does not ask this far. */
const OtherDistance = ({
    reach,
    text,
}: {
    reach: "near" | "far";
    text: string;
}) => {
    const rules = useStore(houseRules);
    const [open, setOpen] = useState(false);
    useStore(regionHere);
    const pack = regionOn(rules);
    const list = [
        ...othersOf(reach),
        ...(pack ? otherLocalChoices(pack) : []).filter(
            (x) => x.other === reach,
        ),
    ];
    const on = list.filter((x) => isAsked(x.subject, rules)).length;
    return (
        <Fold
            title={`Others within ${text}`}
            hint={`Not in the rulebook. ${on || "None"} of ${list.length} on`}
            open={open}
            onToggle={() => setOpen(!open)}
        >
            <Rows label={`Others within ${text}`}>
                <Checks list={list} />
            </Rows>
        </Fold>
    );
};

/** One for each kind of those levels which are in play, by their reach. */
const TentacleSwitches = () => {
    const rules = useStore(houseRules);
    const level = tentacleLevel(useStore(sizeNow), rules);
    const now = tentacleDistances(useStore(edition) ?? "metric", rules);
    const changed = changedChoices(rules).some((x) => x.kind === "tentacles");
    const local = useLocalChoices("tentacles");
    return (
        <>
            {TENTACLE_FIELDS.filter(
                ({ reach }) => level === "both" || level === reach,
            ).map(({ reach, label }) => {
                const title = `${label}, within ${distanceText(now[reach])}`;
                return (
                    <Fragment key={reach}>
                        <Heading>{title}</Heading>
                        <Rows label={title}>
                            <Checks
                                list={[
                                    ...tentaclesOf(reach),
                                    ...local.filter((x) => x.level === reach),
                                ]}
                            />
                        </Rows>
                        <OtherDistance
                            reach={reach}
                            text={distanceText(now[reach])}
                        />
                    </Fragment>
                );
            })}
            {level !== "none" && (
                <>
                    <Heading>Places of your own</Heading>
                    <Rows label="Places of your own">
                        <Checks
                            list={CUSTOM_CHOICES.filter(
                                (x) => x.kind === "tentacles",
                            )}
                        />
                    </Rows>
                </>
            )}
            {changed && level !== "none" && (
                <button
                    type="button"
                    className={cn(actionClass, "mx-2")}
                    onClick={() =>
                        requestRules(
                            standardQuestions("tentacles", rules),
                            `${KINDS.tentacles} questions: the usual ones`,
                        )
                    }
                >
                    Back to the usual ones
                </button>
            )}
        </>
    );
};

const Answers = () => {
    const rules = useStore(houseRules);
    return (
        <Rows label="Time to answer">
            <SwitchRow
                title="Time limit for questions"
                hint="Off: nothing counts down, and no answer is late"
                checked={!rules.noTimer}
                onChange={(on) =>
                    requestRules(
                        { noTimer: !on },
                        `Time limit for questions: ${onOff(on)}`,
                    )
                }
            />
            {!rules.noTimer && (
                <>
                    <AnswerTimeRow />
                    <SwitchRow
                        title="Late: clock stops"
                        hint="Until they answer"
                        checked={rules.clockStops !== false}
                        onChange={(clockStops) =>
                            requestRules(
                                { clockStops },
                                `Clock stops for late answers: ${onOff(clockStops)}`,
                            )
                        }
                    />
                    {rules.clockStops !== false && (
                        <SwitchRow
                            title="Late: may be resumed"
                            hint="Either side can let the clock run on. Not in the rulebook"
                            checked={rules.lateResume !== false}
                            onChange={(lateResume) =>
                                requestRules(
                                    { lateResume },
                                    `Late answers may be resumed: ${onOff(lateResume)}`,
                                )
                            }
                        />
                    )}
                    <SwitchRow
                        title="Late: no cards"
                        checked={rules.noCards === true}
                        onChange={(noCards) =>
                            requestRules(
                                { noCards },
                                `No cards for late answers: ${onOff(noCards)}`,
                            )
                        }
                    />
                </>
            )}
            <SwitchRow
                title="A minute between waiting questions"
                hint="Time to play a curse. Not in the rulebook"
                checked={rules.queueGap !== false}
                onChange={(queueGap) =>
                    requestRules(
                        { queueGap },
                        `A minute between waiting questions: ${onOff(queueGap)}`,
                    )
                }
            />
        </Rows>
    );
};

const Veto = () => {
    const rules = useStore(houseRules);
    return (
        <Rows label="Asking again">
            <RuleSwitch id="xOnce" />
            <ChoiceRow
                title="After a veto"
                hint={
                    !rules.xOnce
                        ? VETO_HINT[rules.veto]
                        : rules.veto === "block"
                          ? "It counts as asked, so the others come first"
                          : "It does not count as asked"
                }
                value={rules.veto}
                options={[
                    { value: "block", label: "Blocked" },
                    { value: "again", label: rules.xOnce ? "Open" : "2x cost" },
                ]}
                onChange={(veto) =>
                    requestRules(
                        { veto },
                        `After a veto: ${veto === "block" ? "blocked" : rules.xOnce ? "may be asked again" : "2x cost"}`,
                    )
                }
            />
            <SwitchRow
                title="Randomize can repeat"
                hint="It may draw the same question again. Off in the rulebook"
                checked={rules.randomizeSame !== false}
                onChange={(randomizeSame) =>
                    requestRules(
                        { randomizeSame },
                        `Randomize can repeat: ${onOff(randomizeSame)}`,
                    )
                }
            />
            <ChoiceRow
                title="Time after randomize"
                hint={
                    rules.randomizeTime === "rest"
                        ? "What was left of the time"
                        : "The full time again"
                }
                value={rules.randomizeTime ?? "new"}
                options={[
                    { value: "new", label: "New" },
                    { value: "rest", label: "Rest" },
                ]}
                onChange={(randomizeTime) =>
                    requestRules(
                        { randomizeTime },
                        `Time after randomize: ${randomizeTime}`,
                    )
                }
            />
        </Rows>
    );
};

const Radar = () => {
    const rules = useStore(houseRules);
    return (
        <Rows>
            <Distances kind="radius" title="Radar sizes" />
            <SwitchRow
                title="Any radar distance"
                hint="Seekers may also type their own"
                checked={freeDistance("radius", rules)}
                onChange={(freeRadar) =>
                    requestRules(
                        { freeRadar },
                        `Any radar distance: ${onOff(freeRadar)}`,
                    )
                }
            />
            <SwitchRow
                title="Radars wider than the map"
                hint="On in the rulebook"
                checked={rules.longRadars === true}
                onChange={(longRadars) =>
                    requestRules(
                        { longRadars },
                        `Radars wider than the map: ${onOff(longRadars)}`,
                    )
                }
            />
        </Rows>
    );
};

const Thermometer = () => {
    const rules = useStore(houseRules);
    return (
        <Rows>
            <Distances kind="thermometer" title="Thermometer sizes" />
            <SwitchRow
                title="Any thermometer distance"
                checked={rules.freeThermometer === true}
                onChange={(freeThermometer) =>
                    requestRules(
                        { freeThermometer },
                        `Any thermometer distance: ${onOff(freeThermometer)}`,
                    )
                }
            />
        </Rows>
    );
};

const Undo = () => {
    const rules = useStore(houseRules);
    return (
        <Rows>
            <ChoiceRow
                title="Undo a misclick"
                value={String(rules.undoSeconds ?? UNDO_SECONDS)}
                options={[
                    { value: "0", label: "Off" },
                    { value: "15", label: "15 s" },
                    { value: "30", label: "30 s" },
                    { value: "60", label: "60 s" },
                ]}
                onChange={(value) =>
                    requestRules(
                        { undoSeconds: Number(value) },
                        `Undo a misclick: ${value === "0" ? "off" : `${value} s`}`,
                    )
                }
            />
        </Rows>
    );
};

const MapEdge = () => {
    const rules = useStore(houseRules);
    return (
        <Rows>
            <ChoiceRow
                title="Edge of the map"
                hint={
                    rules.edge === "zone"
                        ? "The full zone, also outside the map"
                        : "Hide only inside the map"
                }
                value={rules.edge ?? "inside"}
                options={[
                    { value: "inside", label: "Inside" },
                    { value: "zone", label: "Full zone" },
                ]}
                onChange={(edge) =>
                    requestRules(
                        { edge },
                        `Edge of the map: ${edge === "zone" ? "full zone" : "only inside"}`,
                    )
                }
            />
        </Rows>
    );
};

const ICONS: Partial<Record<SetupPage, LucideIcon>> = {
    matching: Blend,
    measuring: Ruler,
    radar: RadarIcon,
    thermometer: ThermometerIcon,
    tentacles: Waypoints,
    photos: Camera,
    weather: CloudSun,
};

/** The four groups of rules as they are now. */
export const useRuleGroups = () => {
    useStore(regionHere);
    return ruleGroups(
        useStore(houseRules),
        useStore(sizeNow),
        useStore(edition) ?? "metric",
        useStore(curseGroups),
        useStore(curseDeck)?.cards.length ?? 0,
    );
};

/** Only in a place which has questions of its own. */
const RegionalSwitch = () => {
    const rules = useStore(houseRules);
    const pack = useStore(regionHere);
    if (!pack) return null;
    const on = regionOn(rules) === pack;
    const { left } = regionalChoices(pack);
    const added = localChoices(pack);
    const text = on
        ? `${added.filter((x) => isAsked(x.subject, rules)).length} questions made for it, ${left.filter((x) => !isAsked(x.subject, rules)).length} usual ones off`
        : `${added.length} questions made for it, in place of ${left.length} usual ones`;
    return (
        <SwitchRow
            icon={MapPin}
            title={pack.name}
            hint={text}
            checked={on}
            onChange={(next) =>
                requestRules(
                    switchRegion(rules, pack, next),
                    `Regional questions of ${pack.name}: ${onOff(next)}`,
                )
            }
        />
    );
};

/** All zones, points and places of your own at once. */
const CustomSwitch = () => {
    const rules = useStore(houseRules);
    const all = CUSTOM_CHOICES.map((x) => x.subject);
    const chosen = CUSTOM_CHOICES.filter((x) => isAsked(x.subject, rules));
    const on = chosen.length;
    return (
        <SwitchRow
            icon={Pencil}
            title="Custom questions"
            hint={
                on > 0 && on < all.length
                    ? `On: ${chosen.map((x) => x.name.toLowerCase()).join(", ")}`
                    : "Zones, points and places you draw yourself"
            }
            checked={on > 0}
            onChange={(next) =>
                requestRules(
                    pickQuestions(all, next, rules),
                    `Custom questions: ${onOff(next)}`,
                )
            }
        />
    );
};

const PasteSwitch = () => {
    const on = !!useStore(houseRules).paste;
    return (
        <SwitchRow
            icon={ClipboardPaste}
            title="Paste question"
            hint="Add one you copied, such as from a chat"
            checked={on}
            onChange={(paste) =>
                requestRules({ paste }, `Paste question: ${onOff(paste)}`)
            }
        />
    );
};

const Questions = () => (
    <Rows>
        {useRuleGroups()
            .find((x) => x.id === "questions")!
            // The regional ones have their switch here
            .lines.filter((x) => x.page !== "questions")
            .map(({ title, text, page }) => (
                <Row
                    key={page}
                    icon={ICONS[page]}
                    title={title}
                    hint={text}
                    onClick={() => openPage("share", `setup-${page}`)}
                />
            ))}
        <CustomSwitch />
        <PasteSwitch />
        <RegionalSwitch />
    </Rows>
);

const CardRules = () => (
    <>
        <DeckRules />
        <Heading>Drawing</Heading>
        <Rows label="Drawing">
            <RuleSwitch id="xNo" />
            <RuleSwitch id="xVeto" />
        </Rows>
        <Heading>Curses</Heading>
        <Rows>
            <Row
                title="Curses in play"
                hint={cursesText(useStore(curseGroups))}
                onClick={() => openPage("share", "setup-curses")}
            />
        </Rows>
    </>
);

/** For what is not made of rows itself. */
const Card = ({ children }: { children: ReactNode }) => (
    <div className="shrink-0 border-y bg-card px-4 py-2">{children}</div>
);

/** What the players agree on: a page for each topic, behind the set-up. */
export const RULE_PAGES: Partial<
    Record<SetupPage, { title: string; rules: string; content: ReactNode }>
> = {
    saved: {
        title: "Saved rules",
        rules: "round",
        content: (
            <Card>
                <SavedRules />
            </Card>
        ),
    },
    questions: {
        title: RULE_GROUPS.questions,
        rules: "asking",
        content: <Questions />,
    },
    matching: {
        title: "Matching questions",
        rules: "matching",
        content: <Matching />,
    },
    measuring: {
        title: "Measuring questions",
        rules: "measuring",
        content: <Measuring />,
    },
    radar: {
        title: "Radar",
        rules: "radius",
        content: (
            <WholeSwitch
                subject="radius"
                title="Radar questions"
                hint="Are you within this distance of us?"
            >
                <Radar />
            </WholeSwitch>
        ),
    },
    thermometer: {
        title: "Thermometer",
        rules: "thermometer",
        content: (
            <WholeSwitch
                subject="thermometer"
                title="Thermometer questions"
                hint="Did we get closer to you?"
            >
                <Thermometer />
            </WholeSwitch>
        ),
    },
    tentacles: {
        title: "Tentacles",
        rules: "tentacles",
        content: (
            <>
                <Rows>
                    <Tentacles />
                </Rows>
                <TentacleSwitches />
            </>
        ),
    },
    photos: {
        title: "Photo questions",
        rules: "photo",
        content: (
            <>
                <PhotoList id="xPhotos" />
                <div className="border-y bg-card">
                    <PhotoChoice />
                </div>
            </>
        ),
    },
    weather: {
        title: "Weather questions",
        rules: "house",
        content: <Weather />,
    },
    asking: {
        title: RULE_GROUPS.asking,
        rules: "asking",
        content: (
            <>
                <Answers />
                <Heading>Asking again</Heading>
                <Veto />
                <Undo />
            </>
        ),
    },
    cards: {
        title: RULE_GROUPS.cards,
        rules: "cards",
        content: <CardRules />,
    },
    curses: {
        title: "Curses in play",
        rules: "curses",
        content: <CurseChoice />,
    },
    numbers: {
        title: "Own curse cards",
        rules: "curses",
        content: (
            <Card>
                <CurseDeckSetup />
            </Card>
        ),
    },
    map: {
        title: RULE_GROUPS.map,
        rules: "round",
        content: (
            <>
                <Card>
                    <Rests />
                </Card>
                <MapEdge />
            </>
        ),
    },
};
