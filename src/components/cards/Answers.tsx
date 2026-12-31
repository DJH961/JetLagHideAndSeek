import { useStore } from "@nanostores/react";
import { useEffect, useState } from "react";

import { ArrowDown, ArrowUp, Check } from "@/components/icons";
import {
    type AnswerPreview,
    answerPreviews,
    pickAnswer,
} from "@/lib/answerPreviews";
import { colorblindMode } from "@/lib/appearance";
import { mapGeoJSON } from "@/lib/context";
import { hider } from "@/lib/hider";
import { areaText, shareText } from "@/lib/searchStation";
import { cn } from "@/lib/utils";
import { affectsArea, currentAnswerId } from "@/maps/answers";
import { canBeNone } from "@/maps/none";
import { hasNone } from "@/maps/questions/none";
import type { Question } from "@/maps/schema";

import { answerOptions } from "./answerLabels";
import {
    AppAnswerMark,
    ByHandHint,
    RoomAnswerNote,
    useAppAnswer,
} from "./ByHand";
import {
    ANSWER_INFO,
    ANSWER_MARKED,
    BUTTON,
    BUTTON_SELECTED,
    chooseAnswer,
    useAnswerMode,
    useOnMap,
} from "./shared";

/** A, B, ... Z, AA, as on the answer areas of the map. */
export const answerLetter = (index: number): string =>
    (index >= 26 ? answerLetter(Math.floor(index / 26) - 1) : "") +
    String.fromCharCode(65 + (index % 26));

export const leftText = (preview: AnswerPreview, affects = true) => {
    // The endgame: one station, so only the ground of its zone counts
    if (preview.fits !== undefined) {
        return preview.fits ? "Station stays in" : "Rules station out";
    }
    if (preview.squareMetres !== undefined) {
        return `${shareText(preview.share)}, ${areaText(preview.squareMetres)}`;
    }
    const stations =
        preview.stations === null
            ? null
            : `${preview.stations} ${preview.stations === 1 ? "station" : "stations"}`;
    // The map area stays whole, so a share would only mislead
    if (!affects) return stations;
    const percent = preview.share * 100;
    const share =
        percent > 0 && percent < 1 ? "<1%" : `${Math.round(percent)}%`;
    return stations ? `${share}, ${stations}` : `${share} left`;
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

/** Whether there is none of what is asked about; true as well if unknown. */
const useNone = (question: Question) => {
    useStore(mapGeoJSON);
    const wanted = canBeNone(question);
    const { type, lat, lng } = question.data as any;
    const [found, setFound] = useState<{ key: string; none: boolean }>();
    const area = mapGeoJSON.get();
    const key = JSON.stringify([type, lat, lng, !!area]);
    useEffect(() => {
        if (!wanted || !area) return;
        const controller = new AbortController();
        hasNone(question, { signal: controller.signal })
            .catch(() => true)
            .then((none) => {
                if (!controller.signal.aborted) setFound({ key, none });
            });
        return () => controller.abort();
    }, [key, wanted, area]);
    return wanted && found?.key === key && found.none;
};

export const Answers = ({
    question,
    disabled,
}: {
    question: Question;
    disabled?: boolean;
}) => {
    const previews = useStore(answerPreviews)[question.key];
    const current = currentAnswerId(question);
    const onMap = useOnMap(question.key);
    const none = useNone(question);
    // Also offered when the map could not tell
    const options = answerOptions(question).filter(
        (x) => x.id !== "none" || none === true || current === "none",
    );
    const worked = useAppAnswer(question);
    const hiding = useStore(hider).enabled;
    const { inRoom, infoOnly, use, unasked, isMarked } =
        useAnswerMode(question);
    if (unasked) return null;
    // Big only while there is still a choice to make
    const compact = infoOnly || current !== null || (inRoom && hiding);

    return (
        <div className="flex flex-col gap-1">
            <ByHandHint question={question} />
            <div
                role="group"
                aria-label={use === "try" ? "What if" : "Answer"}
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
                    const marked = isMarked(option.id);
                    return (
                        <button
                            key={option.id}
                            type="button"
                            aria-pressed={selected || marked}
                            // In a room the lock is about the question only
                            disabled={inRoom ? infoOnly : disabled}
                            onClick={() =>
                                chooseAnswer(
                                    question.key,
                                    selected ? null : option.id,
                                    option.label,
                                    pickAnswer,
                                )
                            }
                            className={cn(
                                BUTTON,
                                "flex-col gap-0 border-2",
                                compact
                                    ? "py-0.5 text-[15px] leading-tight"
                                    : "min-h-14 py-1 text-[17px]",
                                // First, as the chosen one must stand out
                                infoOnly && ANSWER_INFO,
                                selected && BUTTON_SELECTED,
                                marked && ANSWER_MARKED,
                            )}
                        >
                            <span className="flex items-center gap-1 font-semibold">
                                {preview && onMap && (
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
                            {option.id === worked && current === null && (
                                <AppAnswerMark />
                            )}
                            {!preview && previews?.state === "loading" && (
                                <span className="text-xs font-normal">…</span>
                            )}
                            {preview && (
                                <span
                                    className={cn(
                                        "text-xs font-normal tabular-nums transition-opacity duration-300 motion-reduce:transition-none",
                                        previews?.state === "ready" &&
                                            previews.updating &&
                                            "opacity-50",
                                    )}
                                >
                                    {leftText(preview, affectsArea(question))}
                                </span>
                            )}
                        </button>
                    );
                })}
            </div>
            <RoomAnswerNote question={question} />
            {previews?.state === "ready" &&
                previews.answers.some((x) => x.fits !== undefined) && (
                    <p className="text-[13px] text-muted-foreground">
                        This question cuts no ground here. It only rules the
                        station in or out.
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
