import { useStore } from "@nanostores/react";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { atom } from "nanostores";
import { type FormEvent, useEffect, useRef, useState } from "react";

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
import type { GameSize } from "@/lib/edition";
import { changeHouseRules, setAnswerTimes } from "@/lib/game/clock";
import { houseRules, sizeNow } from "@/lib/game/ledger";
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
import { answerMinutes } from "@/lib/game/rules";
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
    const [name, setName] = useState("");
    const [must, setMust] = useState("");
    const own = ownPhotos(rules.photos);
    const full = own.length >= MAX_CUSTOM_PHOTOS;

    // Read fresh, as others in the room may change it meanwhile
    const save = (change: Partial<NonNullable<Rules["photos"]>>) =>
        changeHouseRules({
            photos: { ...houseRules.get().photos, ...change },
        });
    const pick = (list: PhotoRule[], on: boolean) =>
        save({
            picked: {
                ...houseRules.get().photos?.picked,
                ...Object.fromEntries(list.map((rule) => [rule.id, on])),
            },
        });
    const add = (event: FormEvent) => {
        event.preventDefault();
        if (!name.trim() || full) return;
        save({
            custom: [
                ...(houseRules.get().photos?.custom ?? []),
                customPhoto(name, must),
            ],
        });
        setName("");
        setMust("");
    };
    const remove = (id: string) =>
        save({
            custom: (houseRules.get().photos?.custom ?? []).filter(
                (x) => x.id !== id,
            ),
        });

    const box = (rule: PhotoRule) => (
        <label key={rule.id} className={cn(checkClass, "min-w-0 flex-1")}>
            <input
                type="checkbox"
                className={boxClass}
                checked={isInPlay(rule, size, rules.photos)}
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
                            <Plus aria-hidden className="size-4" />
                            Add
                        </button>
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
                e.target.value = String(next);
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
                    onChange={(minutes) => setAnswerTimes({ minutes })}
                />
                <MinutesInput
                    label="Photos"
                    value={answerMinutes("photo", size, rules)}
                    onChange={(photoMinutes) =>
                        setAnswerTimes({ photoMinutes })
                    }
                />
                {changed && (
                    <button
                        type="button"
                        className={cn(actionClass, "shrink-0")}
                        onClick={() =>
                            setAnswerTimes({
                                minutes: undefined,
                                photoMinutes: undefined,
                            })
                        }
                    >
                        Rulebook
                    </button>
                )}
            </div>
        </div>
    );
};

/** What the players agree on, for the settings. */
export const HouseRules = () => {
    const rules = useStore(houseRules);
    const size = useStore(sizeNow);
    const inRoom = !!useStore(room);
    const open = useStore(photosOpen);
    const row = useRef<HTMLButtonElement>(null);
    const count = photosInPlay(size, rules.photos).length;

    useEffect(() => {
        if (open) row.current?.scrollIntoView({ block: "start" });
    }, [open]);

    return (
        <Section title="House rules">
            {inRoom && (
                <p className="pb-2 text-[13px] text-muted-foreground">
                    These apply to everybody in the room.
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
                    onChange={(veto) => changeHouseRules({ veto })}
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
                        changeHouseRules({ undoSeconds: Number(value) })
                    }
                />
            </Row>
            <AnswerTimeRow />
            <div>
                <p className="pt-2 text-[13px] font-semibold text-muted-foreground">
                    Late answers
                </p>
                <Switch
                    label="Clock stops until they answer"
                    checked={rules.clockStops !== false}
                    onChange={(clockStops) => changeHouseRules({ clockStops })}
                />
                <Switch
                    label="No cards"
                    checked={rules.noCards !== false}
                    onChange={(noCards) => changeHouseRules({ noCards })}
                />
            </div>
            <div>
                <p className="pt-2 text-[13px] font-semibold text-muted-foreground">
                    Randomize
                </p>
                <Switch
                    label="Can draw the same question again"
                    checked={rules.randomizeSame !== false}
                    onChange={(randomizeSame) =>
                        changeHouseRules({ randomizeSame })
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
                            changeHouseRules({ randomizeTime })
                        }
                    />
                </Row>
            </div>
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
