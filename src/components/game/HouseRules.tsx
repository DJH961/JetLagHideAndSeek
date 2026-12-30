import { useStore } from "@nanostores/react";
import { ChevronDown, Pencil, Plus, Trash2 } from "lucide-react";
import { atom } from "nanostores";
import {
    type FormEvent,
    type ReactNode,
    useEffect,
    useRef,
    useState,
} from "react";

import { CurseDeckSetup } from "@/components/curses/CurseDeck";
import { DeckRules, useDeckRulesText } from "@/components/deck/DeckRules";
import {
    actionClass,
    boxClass,
    checkClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { Row, Section, Switch } from "@/components/settingsParts";
import { Segmented } from "@/components/ui/segmented";
import { type Distance, edition, type GameSize } from "@/lib/edition";
import {
    type DistanceKind,
    distancesChange,
    distanceText,
    metres,
    sortDistances,
    standardDistances,
} from "@/lib/game/flow";
import { curseDeck, houseRules, isLocked, sizeNow } from "@/lib/game/ledger";
import { type HouseRules as Rules, UNDO_SECONDS } from "@/lib/game/model";
import {
    customPhoto,
    isInPlay,
    MAX_CUSTOM_PHOTOS,
    ownPhotos,
    PHOTO_RULES,
    type PhotoRule,
    photosInPlay,
} from "@/lib/game/photoRules";
import { proposals, proposePhotos } from "@/lib/game/proposals";
import { requestRules, requestSetup } from "@/lib/game/requests";
import { hasExtras } from "@/lib/game/rules";
import {
    answerMinutes,
    tentacleDistances,
    type TentacleLevel,
    tentacleLevel,
    tentacleText,
} from "@/lib/game/rules";
import { applyPhotoDelta } from "@/lib/game/setupChange";
import { openGameSetup, SETUP_SECTIONS } from "@/lib/gameTab";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

import { LocalCards, useLocalCardsText } from "./LocalCards";
import { Rests, restsText } from "./Rests";
import { SavedRules, useRulesInUse } from "./SavedRules";

const VETO_HINT: Record<Rules["veto"], string> = {
    block: "A vetoed question is out for the round.",
    again: "It can be asked again at double cost, as in the rulebook.",
};

type Topic =
    | "saved"
    | "answers"
    | "veto"
    | "extras"
    | "sizes"
    | "photos"
    | "hidercards"
    | "curses"
    | "local"
    | "breaks"
    | "rest";

/** One topic at a time, so that the list stays short. */
const openTopic = atom<Topic | null>(null);

/** Opens the list of photo questions in the set-up. */
export const choosePhotos = () => {
    openTopic.set("photos");
    openGameSetup("rules");
};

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
                checked={isInPlay(rule, size, photos)}
                onChange={(e) => pick([rule], e.target.checked)}
            />
            <span className="min-w-0 break-words py-1">{rule.name}</span>
        </label>
    );

    return (
        <div className="flex flex-col gap-4 pb-4">
            <div className="flex gap-2 [&>button]:flex-1">
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => pick([...PHOTO_RULES, ...own], true)}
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
                    {PHOTO_RULES.filter((r) => groupOf(r) === group).map(box)}
                </div>
            ))}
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
        <div className="py-1.5">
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
const Distances = ({
    kind,
    title,
    children,
}: {
    kind: DistanceKind;
    title: string;
    children?: ReactNode;
}) => {
    const rules = useStore(houseRules);
    const size = useStore(sizeNow);
    const chosenEdition = useStore(edition) ?? "metric";
    const [value, setValue] = useState("");
    const [unit, setUnit] = useState<Distance["unit"]>(
        chosenEdition === "metric" ? "kilometers" : "miles",
    );
    const standard = standardDistances(kind, chosenEdition, size);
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
        <div className="flex flex-col gap-2 py-2">
            <h4 className="text-[15px]">{title}</h4>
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
            {children}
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
        <div className="flex flex-col gap-2 py-2">
            <h4 className="text-[15px]">Tentacles</h4>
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

/** A row with what holds now; a tap opens what can be changed about it. */
const Group = ({
    topic,
    title,
    now,
    children,
}: {
    topic: Topic;
    title: string;
    now: string;
    children: ReactNode;
}) => {
    const open = useStore(openTopic) === topic;
    const row = useRef<HTMLButtonElement>(null);
    // The one open before may have been above, and long
    useEffect(() => {
        if (!open) return;
        // Also opened from other screens, to go straight to its long list
        const block = topic === "photos" ? "start" : "nearest";
        row.current?.scrollIntoView({ block });
    }, [open, topic]);
    return (
        <div>
            <button
                ref={row}
                type="button"
                aria-expanded={open}
                onClick={() => openTopic.set(open ? null : topic)}
                className="flex min-h-14 w-full items-center justify-between gap-3 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                <span className="min-w-0">
                    <span
                        className={cn(
                            "block text-[15px]",
                            open && "font-semibold",
                        )}
                    >
                        {title}
                    </span>
                    <span className="block break-words text-[13px] text-muted-foreground">
                        {now}
                    </span>
                </span>
                <ChevronDown
                    aria-hidden
                    className={cn("size-5 shrink-0", open && "rotate-180")}
                />
            </button>
            {open && (
                <div className="mb-3 rounded-md border border-border px-3 py-1">
                    {children}
                </div>
            )}
        </div>
    );
};

const sentence = (parts: (string | false | undefined)[]) => {
    const text = parts.filter(Boolean).join(", ");
    return text && text[0].toUpperCase() + text.slice(1);
};

/** What the players agree on. */
export const HouseRules = () => {
    const rules = useStore(houseRules);
    const size = useStore(sizeNow);
    const inRoom = !!useStore(room);
    const locked = useStore(isLocked);
    const cards = useStore(curseDeck)?.cards.length ?? 0;
    const localCards = useLocalCardsText();
    const deckRules = useDeckRulesText();
    const [inUse] = useRulesInUse();
    const count = photosInPlay(size, rules.photos).length;
    const undo = rules.undoSeconds ?? UNDO_SECONDS;
    const again = rules.veto === "again";
    const tentacles = tentacleText(useStore(edition) ?? "metric", size, rules);

    return (
        <Section
            title={
                <span
                    id={SETUP_SECTIONS.rules}
                    className="flex items-center gap-1"
                >
                    House rules
                </span>
            }
        >
            {inRoom && !locked && (
                <p className="pb-2 text-[13px] text-muted-foreground">
                    These apply to everybody in the room.
                </p>
            )}
            <Group
                topic="saved"
                title="Saved rules"
                now={
                    inUse
                        ? `“${inUse.name}” is in use`
                        : "Save, use, export or import"
                }
            >
                <div className="py-2">
                    <SavedRules />
                </div>
            </Group>
            <Group
                topic="answers"
                title="Time to answer"
                now={sentence([
                    `${answerMinutes("radius", size, rules)} min`,
                    `photos ${answerMinutes("photo", size, rules)} min`,
                    rules.clockStops !== false && "late: clock stops",
                    rules.noCards !== false && "late: no cards",
                ])}
            >
                <div className="divide-y">
                    <AnswerTimeRow />
                    <Switch
                        label="Late: clock stops"
                        hint="Until they answer"
                        checked={rules.clockStops !== false}
                        onChange={(clockStops) =>
                            requestRules(
                                { clockStops },
                                `Clock stops for late answers: ${onOff(clockStops)}`,
                            )
                        }
                    />
                    <Switch
                        label="Late: no cards"
                        checked={rules.noCards !== false}
                        onChange={(noCards) =>
                            requestRules(
                                { noCards },
                                `No cards for late answers: ${onOff(noCards)}`,
                            )
                        }
                    />
                </div>
            </Group>
            <Group
                topic="veto"
                title="Veto and randomize"
                now={sentence([
                    again ? "veto: again at 2x cost" : "veto: blocked",
                    rules.randomizeSame === false
                        ? "randomize: never the same"
                        : "randomize: can repeat",
                ])}
            >
                <div className="divide-y">
                    <Row label="After a veto" hint={VETO_HINT[rules.veto]}>
                        <Segmented
                            label="After a veto"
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
                    </Row>
                    <Switch
                        label="Randomize can repeat"
                        hint="It may draw the same question again"
                        checked={rules.randomizeSame !== false}
                        onChange={(randomizeSame) =>
                            requestRules(
                                { randomizeSame },
                                `Randomize can repeat: ${onOff(randomizeSame)}`,
                            )
                        }
                    />
                    <Row
                        label="Time after randomize"
                        hint={
                            rules.randomizeTime === "rest"
                                ? "What was left of the time"
                                : "The full time again"
                        }
                    >
                        <Segmented
                            label="Time after randomize"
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
                    </Row>
                </div>
            </Group>
            <Group
                topic="sizes"
                title="Radar, thermometer, tentacles"
                now={sentence([
                    rules.distances?.radius && "own radar sizes",
                    rules.freeRadar === false
                        ? "only the listed radars"
                        : "any radar distance",
                    rules.longRadars && "wide radars",
                    rules.distances?.thermometer && "own thermometer sizes",
                    rules.freeThermometer && "any thermometer distance",
                    tentacles === "none"
                        ? "no tentacles"
                        : `tentacles ${tentacles}`,
                ])}
            >
                <div className="divide-y">
                    <Distances kind="radius" title="Radar sizes">
                        <Switch
                            label="Any radar distance"
                            hint="Seekers may also type their own"
                            checked={rules.freeRadar !== false}
                            onChange={(freeRadar) =>
                                requestRules(
                                    { freeRadar },
                                    `Any radar distance: ${onOff(freeRadar)}`,
                                )
                            }
                        />
                        <Switch
                            label="Radars wider than the map"
                            checked={rules.longRadars === true}
                            onChange={(longRadars) =>
                                requestRules(
                                    { longRadars },
                                    `Radars wider than the map: ${onOff(longRadars)}`,
                                )
                            }
                        />
                    </Distances>
                    <Distances kind="thermometer" title="Thermometer sizes">
                        <Switch
                            label="Any thermometer distance"
                            checked={rules.freeThermometer === true}
                            onChange={(freeThermometer) =>
                                requestRules(
                                    { freeThermometer },
                                    `Any thermometer distance: ${onOff(freeThermometer)}`,
                                )
                            }
                        />
                    </Distances>
                    <Tentacles />
                </div>
            </Group>
            <Group
                topic="extras"
                title="Questions of the show"
                now={hasExtras(rules) ? "In play" : "Rulebook only"}
            >
                <Switch
                    label="Questions of the show"
                    hint="Not in the rulebook: major city, first letter of a division or station, transit type, McDonald's, 7-Eleven, and shorter or longer for station names"
                    checked={hasExtras(rules)}
                    onChange={(extras) =>
                        requestRules(
                            { extras },
                            `Questions of the show: ${onOff(extras)}`,
                        )
                    }
                />
            </Group>
            <Group
                topic="photos"
                title="Photo questions"
                now={`${count} in play`}
            >
                <div className="pt-2">
                    <PhotoChoice />
                </div>
            </Group>
            <Group topic="hidercards" title="Hider cards" now={deckRules}>
                <DeckRules />
            </Group>
            <Group
                topic="curses"
                title="Curse cards"
                now={cards ? `${cards} numbered` : "Standard"}
            >
                <div className="py-2">
                    <CurseDeckSetup />
                </div>
            </Group>
            {localCards && (
                <Group
                    topic="local"
                    title={localCards.title}
                    now={localCards.text}
                >
                    <LocalCards />
                </Group>
            )}
            <Group topic="breaks" title="Rest times" now={restsText(rules)}>
                <Rests />
            </Group>
            <Group
                topic="rest"
                title="Undo and map edge"
                now={sentence([
                    undo ? `undo for ${undo} s` : "no undo",
                    rules.edge === "zone"
                        ? "hide in the full zone"
                        : "hide only inside the map",
                ])}
            >
                <div className="divide-y">
                    <div className="flex flex-col gap-1 py-2">
                        <p className="text-[15px]">Undo a misclick</p>
                        <Segmented
                            label="Undo a misclick"
                            value={String(undo)}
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
                    </div>
                    <Row
                        label="Edge of the map"
                        hint={
                            rules.edge === "zone"
                                ? "The full zone, also outside the map"
                                : "Hide only inside the map"
                        }
                    >
                        <Segmented
                            label="Edge of the map"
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
                    </Row>
                </div>
            </Group>
        </Section>
    );
};
