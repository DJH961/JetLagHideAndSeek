import { useStore } from "@nanostores/react";
import * as React from "react";

import { ConfirmAgain } from "@/components/cards/CategoryGrid";
import {
    CloudSun,
    Droplets,
    Haze,
    Thermometer,
    Umbrella,
    Wind,
} from "@/components/icons";
import { LatitudeLongitude } from "@/components/LatLngPicker";
import {
    mapGeoJSON,
    triggerLocalRefresh,
    updateQuestionData,
} from "@/lib/context";
import {
    catalog,
    type Entry,
    type QuestionState,
    stateOf,
    stateText,
    useAsked,
} from "@/lib/game/catalog";
import { houseRules, sizeNow } from "@/lib/game/ledger";
import {
    refreshWeather,
    weatherField,
    weatherForecast,
    weatherState,
} from "@/lib/weather";
import { valueAt } from "@/maps/grid";
import type { WeatherQuestion } from "@/maps/schema";
import { type Metric, METRICS, weatherText } from "@/maps/weather";

import { answerText } from "./answerLabels";
import { Answers } from "./Answers";
import { QuestionCard } from "./base";
import { BUTTON, BUTTON_SELECTED, useDisplayUnit, useEdition } from "./shared";

export const METRIC_ICONS = {
    temperature: Thermometer,
    humidity: Droplets,
    wind: Wind,
    rain: Umbrella,
    air: Haze,
} satisfies Record<Metric, unknown>;

/** Which weather question to ask. */
export const MetricGrid = ({
    value,
    onPick,
}: {
    value?: Metric;
    onPick: (entry: Entry) => void;
}) => {
    const game = useAsked();
    const rules = useStore(houseRules);
    const entries = catalog(
        useEdition(),
        useStore(sizeNow),
        undefined,
        undefined,
        rules,
    ).filter((x) => x.type === "weather");
    const [again, setAgain] = React.useState<{
        entry: Entry;
        state: QuestionState;
    } | null>(null);
    return (
        <div className="grid grid-cols-2 gap-1">
            {entries.map((entry) => {
                const metric = entry.value as Metric;
                const Icon = METRIC_ICONS[metric];
                const state = stateOf(entry.subject, game);
                const note = stateText(state);
                const selected = metric === value;
                return (
                    <button
                        key={metric}
                        type="button"
                        aria-pressed={selected}
                        disabled={state.blocked && !selected}
                        className={`${BUTTON} min-h-14 flex-col py-1 ${selected ? BUTTON_SELECTED : note ? "border-dashed bg-muted text-muted-foreground" : ""}`}
                        onClick={() =>
                            note && !selected
                                ? setAgain({ entry, state })
                                : onPick(entry)
                        }
                    >
                        <Icon aria-hidden className="size-5" />
                        {entry.name}
                        {note && <span className="font-semibold">{note}</span>}
                    </button>
                );
            })}
            <ConfirmAgain
                state={again?.state ?? null}
                onClose={() => setAgain(null)}
                onConfirm={() => onPick(again!.entry)}
            />
        </div>
    );
};

const clock = (at: number) =>
    new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** What it is where the seekers are, or why nobody knows. */
const Here = ({ data, draft }: { data: WeatherQuestion; draft: boolean }) => {
    const state = useStore(weatherState);
    const imperial = useDisplayUnit() === "miles";
    const { metric, field } = data;
    const { about } = METRICS[metric];
    if (!field) {
        return (
            <div className="flex items-center gap-2">
                <p role="status" className="min-w-0 flex-1 text-[15px]">
                    {state === "loading"
                        ? "Loading the weather…"
                        : "No weather yet. It needs a connection."}
                </p>
                {draft && state !== "loading" && (
                    <button
                        type="button"
                        className={BUTTON}
                        onClick={() => void refreshWeather({ now: true })}
                    >
                        Try again
                    </button>
                )}
            </div>
        );
    }
    return (
        <div className="flex flex-col">
            <p className="text-[15px]">
                At the seekers&apos; pin:{" "}
                <b className="tabular-nums">
                    {weatherText(metric, valueAt(field, data), imperial)}
                </b>
            </p>
            <p className="text-[13px] text-muted-foreground">
                {about && `${about} `}
                {metric !== "rain" && `Values for ${clock(field.at)}. `}
                <a
                    href="https://open-meteo.com/"
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                >
                    Weather data by Open-Meteo.com
                </a>
            </p>
        </div>
    );
};

export const WeatherQuestionComponent = ({
    data,
    questionKey,
    sub,
    className,
}: {
    data: WeatherQuestion;
    questionKey: number;
    sub?: string;
    className?: string;
}) => {
    useStore(triggerLocalRefresh);
    const update = (patch: Record<string, unknown>) =>
        updateQuestionData(questionKey, patch);
    const question = { id: "weather", key: questionKey, data } as const;
    const draft = data.answered === false && !data.submittedAt && data.drag;
    const loaded = useStore(weatherForecast)?.loadedAt;
    const area = useStore(mapGeoJSON);

    // A draft follows the newest weather; once asked, its map stays
    React.useEffect(() => {
        if (!draft) return;
        void refreshWeather();
        if (data.field && data.field.loadedAt === loaded) return;
        const field = weatherField(data.metric);
        if (field) update({ field });
    }, [draft, loaded, data.metric, !data.field, area]);

    return (
        <QuestionCard
            questionKey={questionKey}
            type="weather"
            color={data.color}
            pickers={[
                {
                    control: "metric",
                    icon: <CloudSun aria-hidden className="size-5 shrink-0" />,
                    label: METRICS[data.metric].name,
                    content: (close) => (
                        <MetricGrid
                            value={data.metric}
                            onPick={({ value }) => {
                                close();
                                const metric = value as Metric;
                                if (metric === data.metric) return;
                                update({
                                    metric,
                                    field: weatherField(metric) ?? undefined,
                                });
                            }}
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
            <Here data={data} draft={draft} />
            {data.field && (
                <Answers question={question} disabled={!data.drag} />
            )}
        </QuestionCard>
    );
};
