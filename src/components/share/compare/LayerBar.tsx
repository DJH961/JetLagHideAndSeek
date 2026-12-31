import { useStore } from "@nanostores/react";

import { EyeOff } from "@/components/icons";
import { PatternFill } from "@/components/PatternFill";
import type { AreaComparison } from "@/lib/share/compare";
import { compareLayers, LAYERS, toggleLayer } from "@/lib/share/compareSession";

/** How much of what is left the maps share; also the legend of the big map. */
export const LayerBar = ({ areas }: { areas: AreaComparison }) => {
    const shown = useStore(compareLayers);
    return (
        <div
            role="group"
            aria-label="Areas on the map"
            className="flex gap-0.5"
        >
            {LAYERS.map(({ id, label, color, pattern }) => (
                <button
                    key={id}
                    type="button"
                    aria-pressed={shown[id]}
                    onClick={() => toggleLayer(id)}
                    className="relative flex min-h-11 min-w-[5.5rem] items-center justify-center overflow-hidden rounded-md border-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    // As wide as its share, but never too narrow to read
                    style={{
                        flex: `${areas.share[id]} 1 0%`,
                        borderColor: color,
                    }}
                >
                    {shown[id] && (
                        <PatternFill
                            pattern={pattern}
                            ink={color}
                            opacity={0.8}
                        />
                    )}
                    <span className="relative flex items-center gap-1 rounded bg-background px-1 text-[13px] font-semibold">
                        {!shown[id] && (
                            <EyeOff aria-hidden className="size-4" />
                        )}
                        {label}
                    </span>
                </button>
            ))}
        </div>
    );
};
