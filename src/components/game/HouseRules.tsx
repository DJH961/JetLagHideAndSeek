import { useStore } from "@nanostores/react";
import {
    ChevronDown,
    Pencil,
    Plus,
    Shuffle,
    Timer,
    Trash2,
} from "lucide-react";
import { atom } from "nanostores";
import {
    type FormEvent,
    type ReactNode,
    useEffect,
    useRef,
    useState,
} from "react";

import { CurseCards } from "@/components/flow/CurseCards";
import { RulesIcon } from "@/components/flow/RulesIcon";
import {
    actionClass,
    boxClass,
    checkClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { Row, Section, Switch } from "@/components/settingsParts";
import { Segmented } from "@/components/ui/segmented";
import { panel, panelSize } from "@/lib/appearance";
import { type Distance, edition, type GameSize } from "@/lib/edition";
import {
    type DistanceKind,
    distancesChange,
    distanceText,
    metres,
    sortDistances,
    standardDistances,
} from "@/lib/game/flow";
import { houseRules, isLocked, sizeNow } from "@/lib/game/ledger";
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
import { answerMinutes } from "@/lib/game/rules";
import { applyPhotoDelta } from "@/lib/game/setupChange";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

const VETO_HINT: Record<Rules["veto"], string> = {
    block: "A vetoed question is out for the round.",
    again: "It can be asked again at double cost, as in the rulebook.",
};

/** Opens the list of photo questions in the settings. */
const photosOpen = atom(false);
export const choosePhotos = () => {
    photosOpen.set(true);
    panelSize.set("full");
    panel.set("settings");
};

const SECTION = "house-rules";

/** Scrolls the open settings to the house rules. */
export const openHouseRules = () =>
    // Once the panel is shown
    setTimeout(
        () =>
            document
                .getElementById(SECTION)
                ?.scrollIntoView({ block: "start" }),
        50,
    );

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
    const [open, setOpen] = useState(false);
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
        <div>
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className="flex min-h-14 w-full items-center justify-between gap-3 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                <span className="min-w-0">
                    <span className="block text-[15px]">{title}</span>
                    <span className="block text-[13px] text-muted-foreground">
                        {rules.distances?.[kind]
                            ? list.map(distanceText).join(", ") || "None"
                            : "As in the rulebook"}
                    </span>
                </span>
                <ChevronDown
                    aria-hidden
                    className={cn("size-5 shrink-0", open && "rotate-180")}
                />
            </button>
            {open && (
                <div className="flex flex-col gap-2 pb-3">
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
                                                  (x) =>
                                                      metres(x) !== metres(d),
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
            )}
            {children}
        </div>
    );
};

/** What the players agree on, for the settings. */
export const HouseRules = () => {
    const rules = useStore(houseRules);
    const size = useStore(sizeNow);
    const inRoom = !!useStore(room);
    const open = useStore(photosOpen);
    const locked = useStore(isLocked);
    const row = useRef<HTMLButtonElement>(null);
    const count = photosInPlay(size, rules.photos).length;

    useEffect(() => {
        if (open) row.current?.scrollIntoView({ block: "start" });
    }, [open]);

    return (
        <Section
            title={
                <span id={SECTION} className="flex items-center gap-1">
                    House rules
                    <RulesIcon section="round" />
                </span>
            }
        >
            {inRoom && (
                <p className="pb-2 text-[13px] text-muted-foreground">
                    {locked
                        ? "A game is running, so the other side has to agree to a change."
                        : "These apply to everybody in the room."}
                </p>
            )}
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
            <Row label="Undo a misclick">
                <Segmented
                    label="Undo a misclick"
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
            </Row>
            <AnswerTimeRow />
            <div>
                <p className="flex items-center gap-1.5 pt-2 text-[13px] font-semibold text-muted-foreground">
                    <Timer aria-hidden className="size-4" />
                    Late answers
                </p>
                <Switch
                    label="Clock stops until they answer"
                    checked={rules.clockStops !== false}
                    onChange={(clockStops) =>
                        requestRules(
                            { clockStops },
                            `Clock stops for late answers: ${onOff(clockStops)}`,
                        )
                    }
                />
                <Switch
                    label="No cards"
                    checked={rules.noCards !== false}
                    onChange={(noCards) =>
                        requestRules(
                            { noCards },
                            `No cards for late answers: ${onOff(noCards)}`,
                        )
                    }
                />
            </div>
            <div>
                <p className="flex items-center gap-1.5 pt-2 text-[13px] font-semibold text-muted-foreground">
                    <Shuffle aria-hidden className="size-4" />
                    Randomize
                </p>
                <Switch
                    label="Can draw the same question again"
                    checked={rules.randomizeSame !== false}
                    onChange={(randomizeSame) =>
                        requestRules(
                            { randomizeSame },
                            `Randomize can repeat: ${onOff(randomizeSame)}`,
                        )
                    }
                />
                <Row label="Time to answer after it">
                    <Segmented
                        label="Time to answer after it"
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
            <Distances kind="radius" title="Radar sizes">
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
            <Switch
                label="Tentacles in small games"
                hint={size === "small" ? undefined : "Your game is not small."}
                checked={rules.smallTentacles === true}
                onChange={(smallTentacles) =>
                    requestRules(
                        { smallTentacles },
                        `Tentacles in small games: ${onOff(smallTentacles)}`,
                    )
                }
            />
            <CurseCards />
            <div>
                <button
                    ref={row}
                    type="button"
                    aria-expanded={open}
                    onClick={() => photosOpen.set(!open)}
                    className="flex min-h-14 w-full items-center justify-between gap-3 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    <span className="min-w-0">
                        <span className="block text-[15px]">
                            Photo questions
                        </span>
                        <span className="block text-[13px] text-muted-foreground">
                            {count} in play. Choose, or add your own.
                        </span>
                    </span>
                    <ChevronDown
                        aria-hidden
                        className={cn("size-5 shrink-0", open && "rotate-180")}
                    />
                </button>
                {open && <PhotoChoice />}
            </div>
        </Section>
    );
};
