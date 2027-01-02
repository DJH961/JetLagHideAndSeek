import { PatternFill } from "@/components/PatternFill";
import type { Kind } from "@/lib/kinds";
import { useQuestionStyle } from "@/lib/useQuestionStyle";
import type { Question } from "@/maps/schema";

/** The question's number as in its pin, on a white disc. */
export const Disc = ({
    number,
    kind,
    of,
}: {
    number: number;
    /** For the ring in its colour. */
    kind?: Kind;
    /** The question or its key, if it may have a colour of its own. */
    of?: Question | number;
}) => {
    const found = useQuestionStyle(kind ?? "photo", of);
    const style = kind ? found : null;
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
