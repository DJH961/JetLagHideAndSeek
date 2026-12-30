import { useStore } from "@nanostores/react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";

import { CurseDeckSetup } from "@/components/curses/CurseDeck";
import { DeckRules } from "@/components/deck/DeckRules";
import {
    actionClass,
    boxClass,
    checkClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { ChoiceRow } from "@/components/tabs/ChoiceRow";
import { Heading, Rows, SwitchRow } from "@/components/tabs/parts";
import { Segmented } from "@/components/ui/segmented";
import { type Distance, edition, type GameSize } from "@/lib/edition";
import {
    EXPERT_PARTS,
    type ExpertPart,
    isFullExpert,
    isSingleOn,
    MATCHING_SINGLES,
    pickSingle,
    type SINGLES,
    WEATHER_SINGLES,
    wholeExpert,
} from "@/lib/game/expertParts";
import {
    type DistanceKind,
    distancesChange,
    distanceText,
    metres,
    sortDistances,
    standardDistances,
} from "@/lib/game/flow";
import { houseRules, sizeNow } from "@/lib/game/ledger";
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
import { requestRules, requestSetup } from "@/lib/game/requests";
import {
    answerMinutes,
    freeDistance,
    hasExtras,
    tentacleDistances,
    type TentacleLevel,
    tentacleLevel,
    tentacleText,
} from "@/lib/game/rules";
import { applyPhotoDelta } from "@/lib/game/setupChange";
import { openSetupPage, type SetupPage } from "@/lib/gameTab";
import { cn } from "@/lib/utils";

import { LocalCards } from "./LocalCards";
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
                    As in the rulebook
                </button>
            </div>
            <div>
                <h4 className="text-[13px] font-semibold text-muted-foreground">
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
                </div>
            ))}
            <div>
                <h4 className="text-[13px] font-semibold text-muted-foreground">
                    {rules.xPhotos
                        ? "More, from the usual book"
                        : "More, from the expert pack"}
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
        rules.xDistances,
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
    return (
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
            {rules.distances?.[kind] && (
                <button
                    type="button"
                    className={cn(actionClass, "self-start")}
                    onClick={() => save(standard, "as in the rulebook")}
                >
                    Rulebook
                </button>
            )}
        </div>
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

/** One rule of the expert pack, on the page where it belongs. */
export const PartSwitch = ({ id }: { id: ExpertPart }) => {
    const rules = useStore(houseRules);
    const { name, hint } = EXPERT_PARTS.find((x) => x.id === id)!;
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

/** Questions of the expert pack one by one, for any game. */
const Singles = ({ list }: { list: typeof SINGLES }) => {
    const rules = useStore(houseRules);
    return list.map(({ subject, name }) => (
        <label key={subject} className={cn(checkClass, "px-4")}>
            <input
                type="checkbox"
                className={boxClass}
                checked={isSingleOn(subject, rules)}
                onChange={(e) =>
                    requestRules(
                        pickSingle(subject, e.target.checked, rules),
                        `${name}: ${onOff(e.target.checked)}`,
                    )
                }
            />
            <span className="min-w-0 break-words py-1">{name}</span>
        </label>
    ));
};

const Expert = () => (
    <>
        <Rows>
            <SwitchRow
                strong
                title="Expert mode"
                hint="Turns on all the rules of the expert pack together"
                checked={isFullExpert(useStore(houseRules))}
                onChange={(on) =>
                    requestRules(wholeExpert(on), `Expert mode: ${onOff(on)}`)
                }
            />
        </Rows>
        <Heading>Or rule by rule</Heading>
        <Rows label="Rules of the expert pack">
            {EXPERT_PARTS.map(({ id }) => (
                <PartSwitch key={id} id={id} />
            ))}
        </Rows>
        <Heading>Single weather questions</Heading>
        <Rows label="Single weather questions">
            <Singles list={WEATHER_SINGLES} />
        </Rows>
        <Heading>Single matching questions</Heading>
        <Rows label="Single matching questions">
            <Singles list={MATCHING_SINGLES} />
        </Rows>
    </>
);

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
        tentacleText(chosen, size, { ...rules, tentacles });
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

const Answers = () => {
    const rules = useStore(houseRules);
    return (
        <Rows>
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
            <SwitchRow
                title="Late: no cards"
                checked={rules.noCards !== false}
                onChange={(noCards) =>
                    requestRules(
                        { noCards },
                        `No cards for late answers: ${onOff(noCards)}`,
                    )
                }
            />
        </Rows>
    );
};

const Veto = () => {
    const rules = useStore(houseRules);
    return (
        <Rows>
            {!rules.xOnce && (
                <ChoiceRow
                    title="After a veto"
                    hint={VETO_HINT[rules.veto]}
                    value={rules.veto}
                    options={[
                        { value: "block", label: "Blocked" },
                        { value: "again", label: "2x cost" },
                    ]}
                    onChange={(veto) =>
                        requestRules(
                            { veto },
                            `After a veto: ${veto === "block" ? "blocked" : "2x cost"}`,
                        )
                    }
                />
            )}
            <SwitchRow
                title="Randomize can repeat"
                hint="It may draw the same question again"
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
            <PartSwitch id="xOnce" />
        </Rows>
    );
};

const Sizes = () => {
    const rules = useStore(houseRules);
    return (
        <>
            <Rows>
                <PartSwitch id="xDistances" />
            </Rows>
            <Heading>Radar sizes</Heading>
            <Rows label="Radar sizes">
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
                    checked={rules.longRadars === true}
                    onChange={(longRadars) =>
                        requestRules(
                            { longRadars },
                            `Radars wider than the map: ${onOff(longRadars)}`,
                        )
                    }
                />
            </Rows>
            <Heading>Thermometer sizes</Heading>
            <Rows label="Thermometer sizes">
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
            {!rules.xBook && (
                <>
                    <Heading>Tentacles</Heading>
                    <Rows label="Tentacles">
                        <Tentacles />
                    </Rows>
                </>
            )}
        </>
    );
};

const ShowQuestions = () => {
    const rules = useStore(houseRules);
    return (
        <Rows>
            <SwitchRow
                title="Questions of the show"
                hint={
                    rules.xBook
                        ? "Your game has the expert question list, so they are left out"
                        : "Not in the rulebook: major city, first letter of a division or station, transit type, McDonald's, 7-Eleven, and shorter or longer for station names"
                }
                disabled={rules.xBook}
                checked={!rules.xBook && hasExtras(rules)}
                onChange={(extras) =>
                    requestRules(
                        { extras },
                        `Questions of the show: ${onOff(extras)}`,
                    )
                }
            />
        </Rows>
    );
};

const UndoAndEdge = () => {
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

/** For what is not made of rows itself. */
const Card = ({ children }: { children: ReactNode }) => (
    <div className="shrink-0 border-y bg-card px-4 py-2">{children}</div>
);

/** What the players agree on: a page for each topic, behind the set-up. */
export const RULE_PAGES: Partial<
    Record<SetupPage, { title: string; rules: string; content: ReactNode }>
> = {
    answers: {
        title: "Time to answer",
        rules: "asking",
        content: <Answers />,
    },
    veto: { title: "Veto and randomize", rules: "veto", content: <Veto /> },
    photos: {
        title: "Photo questions",
        rules: "photo",
        content: (
            <>
                <Rows>
                    <PartSwitch id="xPhotos" />
                </Rows>
                <div className="border-y bg-card">
                    <PhotoChoice />
                </div>
            </>
        ),
    },
    sizes: {
        title: "Radar, thermometer, tentacles",
        rules: "radius",
        content: <Sizes />,
    },
    curses: {
        title: "Curse cards",
        rules: "curses",
        content: (
            <>
                <Rows>
                    <PartSwitch id="xCurses" />
                </Rows>
                <Card>
                    <CurseDeckSetup />
                </Card>
            </>
        ),
    },
    rests: {
        title: "Rest times",
        rules: "round",
        content: (
            <Card>
                <Rests />
            </Card>
        ),
    },
    undo: {
        title: "Undo and map edge",
        rules: "hiding",
        content: <UndoAndEdge />,
    },
    saved: {
        title: "Saved rules",
        rules: "round",
        content: (
            <Card>
                <SavedRules />
            </Card>
        ),
    },
    extras: {
        title: "Questions of the show",
        rules: "asking",
        content: <ShowQuestions />,
    },
    expert: { title: "Expert mode", rules: "expert", content: <Expert /> },
    cards: {
        title: "Hider cards",
        rules: "cards",
        content: (
            <>
                <DeckRules />
                <Heading>From the expert pack</Heading>
                <Rows label="From the expert pack">
                    <PartSwitch id="xNo" />
                    <PartSwitch id="xVeto" />
                </Rows>
            </>
        ),
    },
    local: {
        title: "Local curse cards",
        rules: "curses",
        content: (
            <Rows>
                <LocalCards />
            </Rows>
        ),
    },
};
