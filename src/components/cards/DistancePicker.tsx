import * as turf from "@turf/turf";
import { useState } from "react";

import { Check } from "@/components/icons";
import { type Distance, formatDistance } from "@/lib/edition";
import { type QuestionState, stateText } from "@/lib/game/catalog";
import { cn } from "@/lib/utils";
import type { Units } from "@/maps/schema";

import { NumberInput } from "./NumberInput";
import { BUTTON, BUTTON_SELECTED, FIELD } from "./shared";

const meters = ({ value, unit }: Distance) =>
    turf.convertLength(value, unit, "meters");

/** Preset buttons which apply at once, plus any other distance. */
export const DistancePicker = ({
    presets,
    current,
    onPick,
    onPreset,
    onUnit,
    disabled,
    label = "Distance",
    stateFor,
    problemFor,
    free = true,
}: {
    presets: readonly Distance[];
    /** Null while unknown. */
    current: Distance | null;
    onPick: (distance: Distance) => void;
    /** After a preset was tapped, e.g. to close the picker. */
    onPreset?: () => void;
    /** Without it a new unit keeps the number and applies at once. */
    onUnit?: (unit: Units) => void;
    disabled?: boolean;
    label?: string;
    /** Greys out presets which were asked or vetoed. */
    stateFor?: (preset: Distance) => QuestionState;
    /** Why a distance cannot be asked. */
    problemFor?: (distance: Distance) => string | null;
    /** Whether any other distance can be typed. */
    free?: boolean;
}) => {
    const [open, setOpen] = useState(false);
    const matches = (preset: Distance) =>
        current !== null &&
        Math.abs(meters(current) - meters(preset)) <= meters(preset) * 0.01;
    const other = current !== null && !presets.some(matches);

    return (
        <div role="group" aria-label={label} className="flex flex-col gap-2">
            <div className="grid grid-cols-4 gap-1">
                {presets.map((preset) => {
                    const state = stateFor?.(preset);
                    const problem = problemFor?.(preset);
                    const note = problem ?? (state ? stateText(state) : "");
                    return (
                        <button
                            key={`${preset.value}${preset.unit}`}
                            type="button"
                            disabled={disabled || state?.blocked || !!problem}
                            aria-pressed={matches(preset)}
                            onClick={() => {
                                setOpen(false);
                                onPick(preset);
                                onPreset?.();
                            }}
                            className={cn(
                                BUTTON,
                                "flex-wrap tabular-nums",
                                note &&
                                    "border-dashed bg-muted text-muted-foreground",
                                matches(preset) && BUTTON_SELECTED,
                            )}
                        >
                            {matches(preset) && (
                                <Check
                                    aria-hidden
                                    className="size-3 shrink-0"
                                />
                            )}
                            {formatDistance(preset)}
                            {note && (
                                <span className="basis-full text-[13px] leading-tight">
                                    {note}
                                </span>
                            )}
                        </button>
                    );
                })}
                {free && (
                    <button
                        type="button"
                        disabled={disabled}
                        aria-expanded={open}
                        onClick={() => setOpen(!open)}
                        className={cn(
                            BUTTON,
                            "tabular-nums",
                            other && BUTTON_SELECTED,
                        )}
                    >
                        {other ? formatDistance(current) : "Own"}
                    </button>
                )}
            </div>
            {current && problemFor?.(current) && (
                <p role="status" className="text-[13px] font-semibold">
                    {formatDistance(current)}: {problemFor(current)}
                </p>
            )}
            {free && open && current && (
                <div className="flex gap-2">
                    <NumberInput
                        aria-label={`${label}, number`}
                        className={cn(FIELD, "w-24")}
                        value={Number(current.value.toFixed(3))}
                        min={0}
                        disabled={disabled}
                        onChange={(value) =>
                            onPick({ value, unit: current.unit })
                        }
                    />
                    <select
                        aria-label={`${label}, unit`}
                        className={FIELD}
                        value={current.unit}
                        disabled={disabled}
                        onChange={(e) => {
                            const unit = e.target.value as Units;
                            if (onUnit) onUnit(unit);
                            else onPick({ value: current.value, unit });
                        }}
                    >
                        <option value="meters">Meters</option>
                        <option value="kilometers">Kilometers</option>
                        <option value="miles">Miles</option>
                    </select>
                </div>
            )}
        </div>
    );
};
