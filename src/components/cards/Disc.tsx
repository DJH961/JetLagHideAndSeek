import { useStore } from "@nanostores/react";

import { PatternFill } from "@/components/PatternFill";
import { colorblindMode } from "@/lib/appearance";
import { type PinColor, pinStyle } from "@/lib/questionStyle";

/** The question's number as in its pin, on a white disc. */
export const Disc = ({
    number,
    color,
}: {
    number: number;
    /** None for photo questions and the two-pin thermometer. */
    color?: PinColor;
}) => {
    const colorblind = useStore(colorblindMode);
    const style = color ? pinStyle(color, colorblind) : null;
    return (
        <span
            className="relative inline-flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-input"
            style={{ backgroundColor: style?.fill }}
        >
            {style && (
                <PatternFill
                    pattern={style.pattern}
                    ink={style.ink}
                    opacity={0.8}
                />
            )}
            <span className="relative inline-flex size-7 items-center justify-center rounded-full bg-white text-[15px] font-semibold tabular-nums text-black">
                {number || ""}
            </span>
        </span>
    );
};
