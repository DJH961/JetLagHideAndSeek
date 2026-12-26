import { useStore } from "@nanostores/react";
import { ArrowDown, ArrowUp, Check } from "lucide-react";

import {
    type AnswerPreview,
    answerPreviews,
    pickAnswer,
} from "@/lib/answerPreviews";
import { colorblindMode } from "@/lib/appearance";
import { hiderMode } from "@/lib/context";
import { cn } from "@/lib/utils";
import { currentAnswerId } from "@/maps/answers";
import type { Question } from "@/maps/schema";

import { answerOptions } from "./answerLabels";
import { BUTTON, BUTTON_SELECTED } from "./shared";

/** A, B, ... Z, AA, as on the answer areas of the map. */
export const answerLetter = (index: number): string =>
    (index >= 26 ? answerLetter(Math.floor(index / 26) - 1) : "") +
    String.fromCharCode(65 + (index % 26));

export const leftText = (preview: AnswerPreview) => {
    const percent = preview.share * 100;
    const share =
        percent > 0 && percent < 1 ? "<1%" : `${Math.round(percent)}%`;
    return preview.stations === null
        ? `${share} left`
        : `${share} left, ${preview.stations} ${preview.stations === 1 ? "station" : "stations"}`;
};

/** The colour the answer has on the map, with its letter if colourblind. */
export const Swatch = ({
    color,
    letter,
    lettered,
}: {
    color: string;
    letter: string;
    /** The map letters these areas in both modes. */
    lettered?: boolean;
}) => {
    const colorblind = useStore(colorblindMode);
    return colorblind || lettered ? (
        <span
            className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm border-2 bg-card text-xs font-semibold text-foreground"
            style={{ borderColor: color }}
        >
            {letter}
        </span>
    ) : (
        <span
            aria-hidden
            className="size-3 shrink-0 rounded-sm border border-card"
            style={{ backgroundColor: color }}
        />
    );
};

export const Answers = ({
    question,
    disabled,
}: {
    question: Question;
    disabled?: boolean;
}) => {
    const previews = useStore(answerPreviews)[question.key];
    const $hiderMode = useStore(hiderMode);
    const current = currentAnswerId(question);
    const options = answerOptions(question);

    return (
        <div className="flex flex-col gap-1">
            <div
                role="group"
                aria-label="Answer"
                className={cn(
                    "grid gap-1",
                    options.length === 3 ? "grid-cols-3" : "grid-cols-2",
                )}
            >
                {options.map((option, i) => {
                    const preview =
                        previews?.state === "ready"
                            ? previews.answers.find((x) => x.id === option.id)
                            : undefined;
                    const selected = current === option.id;
                    return (
                        <button
                            key={option.id}
                            type="button"
                            aria-pressed={selected}
                            disabled={disabled || !!$hiderMode}
                            onClick={() =>
                                pickAnswer(
                                    question.key,
                                    selected ? null : option.id,
                                )
                            }
                            className={cn(
                                BUTTON,
                                "min-h-14 flex-col py-1 text-[15px]",
                                selected && BUTTON_SELECTED,
                            )}
                        >
                            <span className="flex items-center gap-1 font-semibold">
                                {preview && (
                                    <Swatch
                                        color={preview.color}
                                        letter={answerLetter(i)}
                                    />
                                )}
                                {option.id === "warmer" && (
                                    <ArrowUp aria-hidden className="size-4" />
                                )}
                                {option.id === "colder" && (
                                    <ArrowDown aria-hidden className="size-4" />
                                )}
                                {option.label}
                                {selected && (
                                    <Check aria-hidden className="size-4" />
                                )}
                            </span>
                            {preview && (
                                <span className="text-xs font-normal tabular-nums">
                                    {leftText(preview)}
                                </span>
                            )}
                        </button>
                    );
                })}
            </div>
            {current === null && (
                <p className="text-xs text-muted-foreground">
                    Not answered yet
                </p>
            )}
            {previews?.state === "error" && (
                <p className="text-xs text-destructive">
                    No shares shown: {previews.message}
                </p>
            )}
        </div>
    );
};
