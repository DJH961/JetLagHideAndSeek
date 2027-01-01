import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import { Check } from "lucide-react";
import { useEffect, useState } from "react";

import { LatitudeLongitude } from "@/components/LatLngPicker";
import { PlaceIcon, type PlaceValue } from "@/components/PlaceIcon";
import { answerPreviews, pickAnswer } from "@/lib/answerPreviews";
import {
    mapGeoJSON,
    triggerLocalRefresh,
    updateQuestionData,
} from "@/lib/context";
import { formatDistance } from "@/lib/edition";
import { houseRules, sizeNow } from "@/lib/game/ledger";
import {
    kindFields,
    offeredTentacles,
    sortedDistances,
    tentacleDistance,
    valueOf,
} from "@/lib/game/rules";
import { cn } from "@/lib/utils";
import {
    type AnswerChoice,
    answerChoices,
    currentAnswerId,
} from "@/maps/answers";
import { findTentacleLocations, type TentacleLocationQuery } from "@/maps/api";
import { incompleteIn, metroAround } from "@/maps/metro";
import { tentaclePartition } from "@/maps/questions/tentacles";
import type {
    TentacleKind,
    TentacleQuestion,
    TraditionalTentacleQuestion,
} from "@/maps/schema";

import { answerText } from "./answerLabels";
import { answerLetter, leftText, Swatch } from "./Answers";
import { QuestionCard } from "./base";
import { ByHandHint, RoomAnswerNote, useAppAnswer } from "./ByHand";
import { findCategory, inSentence, rememberCategory } from "./categories";
import { CategoryGrid } from "./CategoryGrid";
import { CustomControls } from "./CustomControls";
import { DistancePicker } from "./DistancePicker";
import { EdgeWarning } from "./EdgeWarning";
import { Held } from "./Held";
import { cancelPrefill, PrefillStatus, runPrefill } from "./prefill";
import {
    ANSWER_INFO,
    ANSWER_MARKED,
    BUTTON,
    BUTTON_SELECTED,
    chooseAnswer,
    FIELD,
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
    const size = useStore(sizeNow);
    const rules = useStore(houseRules);
    const update = (patch: Record<string, unknown>) =>
        updateQuestionData(questionKey, patch);
    const question = { id: "tentacles", key: questionKey, data } as const;
    const distance = { value: data.radius, unit: data.unit };
    const kind = valueOf(data);
    const category = findCategory("tentacles", kind);

    const setCategory = (value: string) => {
        rememberCategory("tentacles", value);
        if (value === kind) return;
        if (value !== "custom") {
            cancelPrefill(questionKey);
            const reach = tentacleDistance(
                chosen,
                value as TentacleKind,
                size,
                rules,
            );
            update({
                location: false,
                answered: false,
                local: undefined,
                ...kindFields("tentacles", value),
                radius: reach.value,
                unit: reach.unit,
            });
            return;
        }
        if (data.locationType === "metro") {
            // Lines are no points to start from
            cancelPrefill(questionKey);
            update({
                locationType: "custom",
                places: [],
                location: false,
                answered: false,
            });
            return;
        }
        const source = data as TraditionalTentacleQuestion &
            TentacleLocationQuery;
        runPrefill(questionKey, async () => {
            const prior: Awaited<ReturnType<typeof findTentacleLocations>> =
                data.locationType === "local"
                    ? (await tentaclePartition(data)).points
                    : await findTentacleLocations(source);
            return {
                locationType: "custom",
                local: undefined,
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
                    control: "category",
                    icon: <PlaceIcon value={kind as PlaceValue} />,
                    label: category.line,
                    content: (close) => (
                        <CategoryGrid
                            kind="tentacles"
                            at={data}
                            value={kind}
                            onPick={(value) => {
                                close();
                                setCategory(value);
                            }}
                        />
                    ),
                },
                {
                    control: "radius",
                    label: `within ${formatDistance(distance)}`,
                    content: (close) => (
                        <DistancePicker
                            label="Reach"
                            presets={
                                // Of places of your own either distance
                                kind !== "custom"
                                    ? [
                                          tentacleDistance(
                                              chosen,
                                              kind as TentacleKind,
                                              size,
                                              rules,
                                          ),
                                      ]
                                    : sortedDistances(
                                          offeredTentacles(chosen, size, rules),
                                      )
                            }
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
                    disabled={!data.drag || data.pinLocked}
                />
            }
        >
            <PrefillStatus questionKey={questionKey} />
            {data.locationType === "custom" && data.drag && (
                <Held questionKey={questionKey} control="places">
                    <CustomControls
                        questionKey={questionKey}
                        data={data}
                        presetTypeHint="custom-tentacles"
                    />
                </Held>
            )}
            {data.locationType === "metro" && <MetroNote data={data} />}
            <EdgeWarning question={question} />
            <PlaceList question={question} disabled={!data.drag} />
        </QuestionCard>
    );
};

/** What the map does not know about the metro here, before it costs cards. */
const MetroNote = ({ data }: { data: TentacleQuestion }) => {
    const { lat, lng, radius, unit } = data;
    const area = useStore(mapGeoJSON);
    const [note, setNote] = useState<string | null>(null);
    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        setNote(null);
        metroAround({ lat, lng, radius, unit }, { signal }).then(
            (net) => {
                if (signal.aborted) return;
                const missing = incompleteIn(net);
                setNote(
                    net.lines.length === 0
                        ? "The map has no metro line within this reach in the game area."
                        : missing.length
                          ? `The map lacks part of the track of ${missing.join(", ")}. The hiders have to answer by hand.`
                          : null,
                );
            },
            () => {
                if (!signal.aborted) {
                    setNote("The metro lines could not be loaded.");
                }
            },
        );
        return () => controller.abort();
    }, [lat, lng, radius, unit, area]);
    return (
        <>
            <p className="text-[13px]">
                The line whose track is nearest to the hiders, not its station.
            </p>
            {note && (
                <p className="text-[13px] font-semibold" role="status">
                    {note}
                </p>
            )}
        </>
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
    const area = useStore(mapGeoJSON);
    const previews = useStore(answerPreviews)[key];
    const { inRoom, infoOnly, unasked, isMarked } = useAnswerMode(question);
    const [attempt, setAttempt] = useState(0);
    const [all, setAll] = useState(false);
    const [search, setSearch] = useState("");
    const request = JSON.stringify([
        valueOf(data),
        data.lat,
        data.lng,
        data.radius,
        data.unit,
        data.locationType === "custom" ? data.places : null,
        // Lines count only inside the game area
        data.locationType === "metro" && !!area,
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
    const category = findCategory("tentacles", valueOf(data));
    const noun =
        data.locationType === "local"
            ? inSentence(category.name)
            : category.name.toLowerCase();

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

    const labelOf = (id: string) =>
        id === "none"
            ? "Not within reach"
            : (rows.find((x) => x.id === id)?.label ?? id);

    const row = (
        id: string,
        content: React.ReactNode,
        preview = previews?.state === "ready"
            ? previews.answers.find((x) => x.id === id)
            : undefined,
    ) => (
        <button
            type="button"
            aria-pressed={selected === id || isMarked(id)}
            disabled={inRoom ? infoOnly : disabled}
            onClick={() =>
                chooseAnswer(
                    key,
                    selected === id ? null : id,
                    labelOf(id),
                    pickAnswer,
                )
            }
            className={cn(
                BUTTON,
                "w-full justify-start gap-2 py-1 text-left",
                infoOnly && ANSWER_INFO,
                selected === id && BUTTON_SELECTED,
                isMarked(id) && ANSWER_MARKED,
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

    // Nothing to pick on a question which is not asked yet
    if (unasked) return null;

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
            <RoomAnswerNote question={question} />
        </div>
    );
};
