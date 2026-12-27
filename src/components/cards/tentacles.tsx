import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import { Check } from "lucide-react";
import { useEffect, useState } from "react";

import { LatitudeLongitude } from "@/components/LatLngPicker";
import { PlaceIcon } from "@/components/PlaceIcon";
import { answerPreviews, pickAnswer } from "@/lib/answerPreviews";
import { triggerLocalRefresh, updateQuestionData } from "@/lib/context";
import { EDITIONS, formatDistance, tentacleDistance } from "@/lib/edition";
import { enterAnswer } from "@/lib/share/manualAnswers";
import { cn } from "@/lib/utils";
import {
    type AnswerChoice,
    answerChoices,
    currentAnswerId,
} from "@/maps/answers";
import { findTentacleLocations } from "@/maps/api";
import type {
    APILocations,
    TentacleQuestion,
    TraditionalTentacleQuestion,
} from "@/maps/schema";

import { answerText } from "./answerLabels";
import { answerLetter, leftText, Swatch } from "./Answers";
import { QuestionCard } from "./base";
import { ByHandHint, useAppAnswer } from "./ByHand";
import { findCategory, rememberCategory } from "./categories";
import { CategoryGrid } from "./CategoryGrid";
import { CustomControls } from "./CustomControls";
import { DistancePicker } from "./DistancePicker";
import { EdgeWarning } from "./EdgeWarning";
import { cancelPrefill, PrefillStatus, runPrefill } from "./prefill";
import {
    ANSWER_INFO,
    BUTTON,
    BUTTON_SELECTED,
    chooseAnswer,
    FIELD,
    TEXT_BUTTON,
    useAnswerMode,
    useEdition,
    useOnMap,
} from "./shared";

export const TentacleQuestionComponent = ({
    data,
    questionKey,
    sub,
    className,
}: {
    data: TentacleQuestion;
    questionKey: number;
    sub?: string;
    className?: string;
}) => {
    useStore(triggerLocalRefresh);
    const chosen = useEdition();
    const update = (patch: Record<string, unknown>) =>
        updateQuestionData(questionKey, patch);
    const question = { id: "tentacles", key: questionKey, data } as const;
    const distance = { value: data.radius, unit: data.unit };
    const category = findCategory("tentacles", data.locationType);

    const setCategory = (value: string) => {
        rememberCategory("tentacles", value);
        if (value === data.locationType) return;
        if (value !== "custom") {
            cancelPrefill(questionKey);
            const reach = tentacleDistance(chosen, value as APILocations);
            update({
                location: false,
                answered: false,
                locationType: value,
                radius: reach.value,
                unit: reach.unit,
            });
            return;
        }
        const source = data as TraditionalTentacleQuestion;
        runPrefill(questionKey, async () => {
            const prior = await findTentacleLocations(source);
            return {
                locationType: "custom",
                places: prior.features.map((x) => ({
                    ...x,
                    properties: {
                        ...x.properties,
                        name:
                            (x.properties as any)?.["name:en"] ??
                            x.properties?.name,
                    },
                })),
                location: false,
                answered: false,
            };
        });
    };

    return (
        <QuestionCard
            questionKey={questionKey}
            type="tentacles"
            color={data.color}
            pickers={[
                {
                    icon: <PlaceIcon value={data.locationType} />,
                    label: category.line,
                    content: (close) => (
                        <CategoryGrid
                            kind="tentacles"
                            at={data}
                            value={data.locationType}
                            onPick={(value) => {
                                close();
                                setCategory(value);
                            }}
                        />
                    ),
                },
                {
                    label: `within ${formatDistance(distance)}`,
                    content: (close) => (
                        <DistancePicker
                            label="Reach"
                            presets={[
                                EDITIONS[chosen].tentacles.near,
                                EDITIONS[chosen].tentacles.far,
                            ]}
                            current={distance}
                            onPick={({ value, unit }) =>
                                update({ radius: value, unit })
                            }
                            onPreset={close}
                        />
                    ),
                },
            ]}
            pin={data}
            answer={answerText(question)}
            sub={sub}
            className={className}
            locked={!data.drag}
            setLocked={(locked) => update({ drag: !locked })}
            hidden={data.hidden}
            setHidden={(hidden) => update({ hidden })}
            location={
                <LatitudeLongitude
                    latitude={data.lat}
                    longitude={data.lng}
                    onChange={(lat, lng) =>
                        update({
                            ...(lat !== null && { lat }),
                            ...(lng !== null && { lng }),
                        })
                    }
                    disabled={!data.drag}
                />
            }
        >
            <PrefillStatus questionKey={questionKey} />
            {data.locationType === "custom" && data.drag && (
                <CustomControls
                    questionKey={questionKey}
                    data={data}
                    presetTypeHint="custom-tentacles"
                />
            )}
            <EdgeWarning question={question} />
            <PlaceList question={question} disabled={!data.drag} />
        </QuestionCard>
    );
};

const VISIBLE = 5;

const PlaceList = ({
    question,
    disabled,
}: {
    question: { id: "tentacles"; key: number; data: TentacleQuestion };
    disabled: boolean;
}) => {
    const { data, key } = question;
    const previews = useStore(answerPreviews)[key];
    const { inRoom, infoOnly } = useAnswerMode(question);
    const [attempt, setAttempt] = useState(0);
    const [all, setAll] = useState(false);
    const [search, setSearch] = useState("");
    const request = JSON.stringify([
        data.locationType,
        data.lat,
        data.lng,
        data.radius,
        data.unit,
        data.locationType === "custom" ? data.places : null,
    ]);
    const [loaded, setLoaded] = useState<{
        request: string;
        places?: AnswerChoice[];
    } | null>(null);

    useEffect(() => {
        const controller = new AbortController();
        setLoaded(null);
        answerChoices(question, controller.signal).then(
            (choices) => {
                if (controller.signal.aborted) return;
                setLoaded({
                    request,
                    places: choices.filter((x) => x.id !== "none"),
                });
            },
            () => {
                if (!controller.signal.aborted) setLoaded({ request });
            },
        );
        return () => controller.abort();
    }, [request, attempt]);

    const current = loaded?.request === request ? loaded : null;
    const selected = currentAnswerId(question);
    const worked = useAppAnswer(question);
    const onMap = useOnMap(key);
    const category = findCategory("tentacles", data.locationType);
    const noun = category.name.toLowerCase();

    // Letters follow the order of the answers, not the order listed here
    const rows = (current?.places ?? [])
        .map((place, i) => ({
            ...place,
            letter: answerLetter(i),
            distance: turf.distance(
                [data.lng, data.lat],
                (place.patch.location as any).geometry.coordinates,
                { units: data.unit },
            ),
        }))
        .sort((a, b) => a.distance - b.distance);
    const found = search
        ? rows.filter((x) =>
              x.label.toLowerCase().includes(search.toLowerCase()),
          )
        : rows;
    const shown =
        all || search
            ? found
            : found.filter(
                  (x, i) => i < VISIBLE || x.id === selected || x.id === worked,
              );
    const missing =
        current?.places &&
        selected !== null &&
        selected !== "none" &&
        !rows.some((x) => x.id === selected);

    const row = (
        id: string,
        content: React.ReactNode,
        preview = previews?.state === "ready"
            ? previews.answers.find((x) => x.id === id)
            : undefined,
    ) => (
        <button
            type="button"
            aria-pressed={selected === id}
            disabled={inRoom ? infoOnly : disabled}
            onClick={() =>
                chooseAnswer(
                    key,
                    selected === id ? null : id,
                    id === "none"
                        ? "Not within reach"
                        : (rows.find((x) => x.id === id)?.label ?? id),
                    pickAnswer,
                )
            }
            className={cn(
                BUTTON,
                "w-full justify-start gap-2 py-1 text-left",
                selected === id && BUTTON_SELECTED,
                infoOnly && ANSWER_INFO,
            )}
        >
            {content}
            <span className="ml-auto shrink-0 text-right text-xs font-normal tabular-nums">
                {id === worked && selected === null && (
                    <span className="block">App&apos;s answer</span>
                )}
                {preview && leftText(preview)}
            </span>
            {selected === id && (
                <Check aria-hidden className="size-4 shrink-0" />
            )}
        </button>
    );

    return (
        <div role="group" aria-label="Answer" className="flex flex-col gap-1">
            <ByHandHint question={question} />
            {!current && (
                <p className="text-[13px] text-muted-foreground" role="status">
                    Loading {noun}…
                </p>
            )}
            {current && !current.places && (
                <div className="flex items-center gap-2 text-[13px]">
                    <span className="flex-1 text-destructive">
                        Could not load {noun}. Check your connection.
                    </span>
                    <button
                        type="button"
                        className={BUTTON}
                        onClick={() => setAttempt((x) => x + 1)}
                    >
                        Retry
                    </button>
                </div>
            )}
            {rows.length > VISIBLE && (
                <input
                    type="search"
                    aria-label={`Search ${noun}`}
                    placeholder={`Search ${noun}`}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className={FIELD}
                />
            )}
            {missing && (
                <>
                    <p className="text-xs text-destructive">
                        The selected place is not within this reach. Tap it to
                        clear.
                    </p>
                    {row(
                        selected,
                        <span className="min-w-0 break-words">
                            {answerText(question)}
                        </span>,
                    )}
                </>
            )}
            {shown.map((place) => (
                <div key={place.id}>
                    {row(
                        place.id,
                        <>
                            {onMap && (
                                <Swatch
                                    color={place.color}
                                    letter={place.letter}
                                    lettered
                                />
                            )}
                            <span className="min-w-0">
                                <span className="block break-words">
                                    {place.label}
                                </span>
                                <span className="block text-xs font-normal tabular-nums">
                                    {formatDistance({
                                        value: place.distance,
                                        unit: data.unit,
                                    })}
                                </span>
                            </span>
                        </>,
                    )}
                </div>
            ))}
            {search && found.length === 0 && (
                <p className="text-[13px] text-muted-foreground">
                    No match for “{search}”.
                </p>
            )}
            {!search && rows.length > VISIBLE && (
                <button
                    type="button"
                    aria-expanded={all}
                    className={BUTTON}
                    onClick={() => setAll(!all)}
                >
                    {all ? "Show fewer" : `Show all ${rows.length} ${noun}`}
                </button>
            )}
            {row("none", <span>Not within reach</span>)}
            {infoOnly && (
                <button
                    type="button"
                    className={TEXT_BUTTON}
                    onClick={() => enterAnswer(key)}
                >
                    Enter the answer yourself
                </button>
            )}
        </div>
    );
};
