import { useStore } from "@nanostores/react";

import PresetsDialog from "@/components/PresetsDialog";
import { panel } from "@/lib/appearance";
import { levelPackAt } from "@/lib/areas";
import { drawingQuestionKey } from "@/lib/context";
import { LEVELS } from "@/lib/game/rules";
import { cn } from "@/lib/utils";

import { BUTTON } from "./shared";

/** Drawing on the map and presets of custom questions. */
export const CustomControls = ({
    questionKey,
    data,
    presetTypeHint,
}: {
    questionKey: number;
    data: unknown;
    presetTypeHint: string;
}) => {
    const drawing = useStore(drawingQuestionKey) === questionKey;
    return (
        <div className="grid grid-cols-2 gap-1">
            <button
                type="button"
                aria-pressed={drawing}
                className={cn(
                    BUTTON,
                    drawing && "border-primary font-semibold",
                )}
                onClick={() => {
                    if (drawing) {
                        drawingQuestionKey.set(-1);
                        return;
                    }
                    drawingQuestionKey.set(questionKey);
                    panel.set("map");
                }}
            >
                {drawing ? "Stop drawing" : "Edit on map"}
            </button>
            {/* Quiet, so that the answer stays the one filled button */}
            <div className="[&>button]:h-full [&>button]:min-h-11 [&>button]:border [&>button]:border-input [&>button]:bg-card [&>button]:text-foreground [&>button]:hover:bg-accent">
                <PresetsDialog data={data} presetTypeHint={presetTypeHint} />
            </div>
        </div>
    );
};

export const ZoneLevel = ({
    at,
    level,
    allowed,
    onChange,
    disabled,
}: {
    /** The question's pin, which decides the levels offered. */
    at: { lat: number; lng: number };
    level: number;
    /** Those of the house rules. */
    allowed: number[];
    onChange: (level: number) => void;
    disabled?: boolean;
}) => {
    const pack = levelPackAt(at.lat, at.lng);
    const local = pack?.levels ?? null;
    const name = local ? "Zone type" : "OSM zone level";
    // Asked or drafted before the rule changed
    const offered = (x: number) => x === level || allowed.includes(x);
    // One line where nothing can be chosen
    if (disabled) {
        return (
            <p className="text-[13px]">
                <span className="text-muted-foreground">{name}: </span>
                {local?.find((x) => x.level === level)?.label ??
                    `Level ${level}`}
            </p>
        );
    }
    return (
        <label className="flex flex-col gap-1 text-[13px]">
            {name}
            <select
                className="min-h-11 rounded-md border border-input bg-card px-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                value={level}
                onChange={(e) => onChange(Number(e.target.value))}
            >
                {local && !local.some((x) => x.level === level) && (
                    <option value={level}>
                        Level {level} (not in {pack!.name})
                    </option>
                )}
                {local
                    ?.filter((x) => offered(x.level))
                    .map((x) => (
                        <option key={x.level} value={x.level}>
                            {x.label}
                            {x.note ? ` (${x.note})` : ""}
                        </option>
                    ))}
                {!local &&
                    LEVELS.filter(offered).map((x) => (
                        <option key={x} value={x}>
                            Level {x}
                            {x === 2
                                ? " (country)"
                                : x === 3
                                  ? " (region in Japan)"
                                  : x === 4
                                    ? " (prefecture in Japan)"
                                    : ""}
                        </option>
                    ))}
            </select>
        </label>
    );
};
