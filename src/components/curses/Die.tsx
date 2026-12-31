/** A die which tumbles for a moment and then shows what was rolled. */
import { useEffect, useState } from "react";

const PIPS = [[4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8]];
const faceOf = (value: number) =>
    value === 6 ? [0, 2, 3, 5, 6, 8] : PIPS[value - 1];

export const Face = ({ value }: { value: number }) => (
    <span
        role="img"
        aria-label={`Die: ${value}`}
        className="grid size-11 shrink-0 grid-cols-3 grid-rows-3 rounded-lg border-2 border-foreground bg-background p-1"
    >
        {Array.from({ length: 9 }, (_, i) => (
            <span key={i} className="flex items-center justify-center">
                {faceOf(value).includes(i) && (
                    <span className="size-1.5 rounded-full bg-foreground" />
                )}
            </span>
        ))}
    </span>
);

/** For a real die: which number it showed. */
export const DieInput = ({
    label,
    onPick,
}: {
    label: string;
    onPick: (value: number) => void;
}) => (
    <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-[15px] font-semibold">{label}</legend>
        <div className="grid grid-cols-6 justify-items-center gap-1">
            {[1, 2, 3, 4, 5, 6].map((value) => (
                <button
                    key={value}
                    type="button"
                    aria-label={String(value)}
                    className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => onPick(value)}
                >
                    <Face value={value} />
                </button>
            ))}
        </div>
    </fieldset>
);

export const Die = ({ value }: { value: number }) => {
    const [shown, setShown] = useState(value);
    useEffect(() => {
        setShown(value);
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            return;
        }
        let turns = 8;
        const timer = setInterval(() => {
            turns--;
            setShown(turns > 0 ? 1 + ((value + turns) % 6) : value);
            if (turns <= 0) clearInterval(timer);
        }, 110);
        return () => clearInterval(timer);
    }, [value]);
    return <Face value={shown} />;
};
