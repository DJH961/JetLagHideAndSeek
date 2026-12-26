import { useStore } from "@nanostores/react";

import PresetsDialog from "@/components/PresetsDialog";
import { panel } from "@/lib/appearance";
import { drawingQuestionKey } from "@/lib/context";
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
    level,
    onChange,
    disabled,
}: {
    level: number;
    onChange: (level: number) => void;
    disabled?: boolean;
}) => (
    <label className="flex flex-col gap-1 text-[13px]">
        OSM zone level
        <select
            className="min-h-11 rounded-md border border-input bg-card px-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            value={level}
            disabled={disabled}
            onChange={(e) => onChange(Number(e.target.value))}
        >
            {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((x) => (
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
