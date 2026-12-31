/**
 * For hiders: try questions the seekers may ask. All of it stays on this
 * phone; see `tryQuestions.ts`. Nothing runs while its page is closed.
 */
import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import _ from "lodash";
import { atom } from "nanostores";
import { type ReactNode, useEffect, useState } from "react";

import { CATEGORIES } from "@/components/cards/categories";
import { LineChoice } from "@/components/cards/LineChoice";
import { NumberInput } from "@/components/cards/NumberInput";
import { BUTTON, FIELD, useEdition } from "@/components/cards/shared";
import { METRIC_ICONS } from "@/components/cards/weather";
import {
    Check,
    EyeOff,
    GitCompare,
    Map as MapIcon,
    MapPin,
    Plus,
    TrainFront,
    X,
} from "@/components/icons";
import { PlaceIcon, type PlaceValue } from "@/components/PlaceIcon";
import { Heading } from "@/components/tabs/parts";
import { TypeIcon } from "@/components/TypeIcon";
import { Segmented } from "@/components/ui/segmented";
import { hidingRadiusUnits, mapGeoJSON, trainStations } from "@/lib/context";
import { type Distance, EDITIONS, formatDistance } from "@/lib/edition";
import {
    catalog,
    type Entry,
    type Listed,
    listQuestions,
    stateText,
    useAsked,
} from "@/lib/game/catalog";
import { houseRules, sizeNow } from "@/lib/game/ledger";
import { freeDistance, measure } from "@/lib/game/rules";
import { seekersAt } from "@/lib/game/travelAgent";
import { hider } from "@/lib/hider";
import { mapOverlays } from "@/lib/mapOverlays";
import { openPage } from "@/lib/panelPages";
import { QUESTION_LABELS } from "@/lib/questionStyle";
import { clockTick, serverNow } from "@/lib/share/endgame";
import { players } from "@/lib/share/gameRoom";
import {
    addTried,
    removeTried,
    type Result,
    type Row,
    setCompare,
    setSeekers,
    type Station,
    stationPool,
    together,
    triedData,
    tryOne,
    tryOverlays,
    tryState,
} from "@/lib/tryQuestions";
import { cn } from "@/lib/utils";
import { refreshWeather } from "@/lib/weather";
import { zoneRadius } from "@/lib/zoneRadius";
import { isInHidingZone } from "@/maps/hiderAnswer";
import { isLineQuestion, lineText } from "@/maps/lines";
import type { Question, Units } from "@/maps/schema";
import type { Metric } from "@/maps/weather";

import { actionClass, primaryClass } from "./styles";
import {
    cancelPick,
    pickOnMap,
    stationOf,
    useStationList,
} from "./useStationList";

type TryType = Question["id"];

export const TRY_TYPES = (
    [
        "radius",
        "thermometer",
        "matching",
        "measuring",
        "tentacles",
        "weather",
    ] as const
).map((id) => ({ id: id as TryType, label: QUESTION_LABELS[id] }));

/** Jumps of the seekers' GPS smaller than this change nothing. */
const MOVED_M = 100;

const note = "px-4 text-[13px] leading-snug text-muted-foreground";

type Judged = Station & { own: boolean };
/** For the line at the bottom of the page. */
const worked = atom<{ rows: Row[]; total: number | null; judged: Judged[] }>({
    rows: [],
    total: null,
    judged: [],
});

const useLive = () => {
    const everyone = useStore(players);
    useStore(clockTick);
    return seekersAt(everyone, serverNow());
};

const short = (name: string) =>
    name.length > 10 ? `${name.slice(0, 9).trim()}…` : name;

/** Where the questions are asked from. */
const SeekersAt = () => {
    const { mode, at } = useStore(tryState);
    const live = useLive();
    const said =
        mode === "now"
            ? !live
                ? "No seeker location is shared. Tap the map instead."
                : live.old
                  ? `Last known position of ${live.name}.`
                  : null
            : at
              ? `At ${at.lat.toFixed(4)}, ${at.lng.toFixed(4)}.`
              : "Tap the map where you expect them.";
    return (
        <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2 px-2">
                <h3 className="shrink-0 pl-2 text-[13px] font-semibold max-[359px]:w-14">
                    Seekers at
                </h3>
                <Segmented
                    label="Seekers at"
                    className="min-w-0 flex-1"
                    value={mode}
                    options={[
                        {
                            value: "now",
                            label: live
                                ? `${short(live.name)}, ${live.old ? "old" : "now"}`
                                : "Live",
                            icon: MapPin,
                        },
                        { value: "tap", label: "Tap the map", icon: MapIcon },
                    ]}
                    onChange={(next) => {
                        if (next === "now") {
                            cancelPick();
                            setSeekers("now", live);
                            return;
                        }
                        setSeekers("tap", at);
                        pickOnMap("Tap where the seekers are", (lat, lng) =>
                            setSeekers("tap", { lat, lng }),
                        );
                    }}
                />
            </div>
            {said && (
                <p className={note} role="status">
                    {said}
                </p>
            )}
        </div>
    );
};

const useEntries = () => {
    const { station } = useStore(hider);
    const { at } = useStore(tryState);
    const edition = useEdition();
    const size = useStore(sizeNow);
    const rules = useStore(houseRules);
    const game = useAsked();
    return listQuestions(
        catalog(edition, size, at ?? station ?? undefined, undefined, rules),
        game,
    ).filter((x) => x.type !== "photo");
};

/** The kinds of questions, as in the picker of the seekers. */
const Kinds = () => {
    const entries = useEntries();
    const { at } = useStore(tryState);
    return (
        <div className="mx-2 grid shrink-0 grid-cols-2 gap-1">
            {TRY_TYPES.filter(({ id }) =>
                entries.some((x) => x.type === id),
            ).map(({ id, label }) => (
                <button
                    key={id}
                    type="button"
                    disabled={!at}
                    className={`${BUTTON} min-h-20 flex-col py-1 text-center`}
                    onClick={() => openPage("hider", `try-${id}`)}
                >
                    <TypeIcon type={id} />
                    <span className="text-[15px] font-semibold">{label}</span>
                </button>
            ))}
        </div>
    );
};

const Private = () => (
    <p className={`flex items-center gap-1.5 ${note}`}>
        <EyeOff className="size-4 shrink-0" aria-hidden />
        Only on this phone. Nothing is sent.
    </p>
);

export const TryPick = () => (
    <>
        <SeekersAt />
        <Kinds />
        <Private />
    </>
);

/** One question to choose; a dashed one was asked already. */
const Choice = ({
    entry,
    onPick,
    children,
    className,
}: {
    entry: Listed;
    onPick: (entry: Entry) => void;
    children: ReactNode;
    className?: string;
}) => {
    const said = stateText(entry.state);
    return (
        <button
            type="button"
            className={cn(
                BUTTON,
                "min-w-0 flex-col py-1 text-center leading-tight tabular-nums",
                said && "border-dashed bg-muted text-muted-foreground",
                className,
            )}
            onClick={() => onPick(entry)}
        >
            {children}
            {said && <span className="font-semibold">{said}</span>}
        </button>
    );
};

const OwnRadar = ({ onAdd }: { onAdd: (distance: Distance) => void }) => {
    const edition = useEdition();
    const [open, setOpen] = useState(false);
    const [value, setValue] = useState<Distance>({
        value: 1,
        unit: EDITIONS[edition].defaultUnit,
    });
    return (
        <>
            <button
                type="button"
                aria-expanded={open}
                className={`${BUTTON} min-h-14 font-semibold`}
                onClick={() => setOpen(!open)}
            >
                Own radar
            </button>
            {open && (
                <div className="col-span-3 flex gap-1">
                    <NumberInput
                        autoFocus
                        aria-label="Own distance, number"
                        className={`${FIELD} min-w-0 flex-1`}
                        value={value.value}
                        min={0}
                        onChange={(next) => setValue({ ...value, value: next })}
                    />
                    <select
                        aria-label="Own distance, unit"
                        className={FIELD}
                        value={value.unit}
                        onChange={(e) =>
                            setValue({
                                ...value,
                                unit: e.target.value as Units,
                            })
                        }
                    >
                        <option value="meters">m</option>
                        <option value="kilometers">km</option>
                        <option value="miles">mi</option>
                    </select>
                    <button
                        type="button"
                        className={primaryClass}
                        disabled={!(value.value > 0)}
                        onClick={() => onAdd(value)}
                    >
                        Try
                    </button>
                </div>
            )}
        </>
    );
};

/** The questions of one kind; the chosen one is added to the page before. */
export const TryKind = ({ type }: { type: TryType }) => {
    const { at } = useStore(tryState);
    const rules = useStore(houseRules);
    const entries = useEntries().filter((x) => x.type === type);
    const [lineFor, setLineFor] = useState<Entry | null>(null);
    useEffect(() => cancelPick, []);
    useEffect(() => {
        if (type === "weather") void refreshWeather();
    }, [type]);

    const add = (
        entry: Entry,
        label: string,
        data: Record<string, unknown>,
    ) => {
        addTried(entry, label, data);
        openPage("hider", "try");
    };
    const pick = (entry: Entry) => {
        if (type === "thermometer") {
            pickOnMap("Tap where the thermometer ends", (lat, lng) =>
                add(
                    entry,
                    entry.label,
                    triedData(entry, { end: { lat, lng } }),
                ),
            );
            return;
        }
        const line =
            type === "matching" &&
            isLineQuestion({ id: "matching", data: { type: entry.value } });
        if (line) setLineFor(entry);
        else add(entry, entry.label, triedData(entry));
    };

    if (lineFor && at) {
        return (
            <>
                <Heading big>{lineFor.name}</Heading>
                <div className="px-2">
                    <LineChoice
                        type={lineFor.value!}
                        at={at}
                        onPick={(line) =>
                            add(
                                lineFor,
                                `${lineFor.label}, ${lineText({ type: lineFor.value!, line })}`,
                                triedData(lineFor, { line }),
                            )
                        }
                    />
                </div>
                <button
                    type="button"
                    className={`${actionClass} mx-2`}
                    onClick={() => setLineFor(null)}
                >
                    Another question
                </button>
            </>
        );
    }

    if (type === "radius" || type === "thermometer") {
        return (
            <>
                <SeekersAt />
                <div className="mx-2 grid shrink-0 grid-cols-3 gap-1">
                    {entries.map((entry) => (
                        <Choice
                            key={entry.subject}
                            entry={entry}
                            onPick={pick}
                            className={cn(
                                "min-h-14",
                                !stateText(entry.state) && "font-semibold",
                            )}
                        >
                            {entry.name}
                        </Choice>
                    ))}
                    {type === "radius" && freeDistance(type, rules) && (
                        <OwnRadar
                            onAdd={(distance) =>
                                pick({
                                    type,
                                    distance,
                                    subject: `${type}:${measure(distance)}`,
                                    label: `${QUESTION_LABELS[type]} ${formatDistance(distance)}`,
                                    name: formatDistance(distance),
                                })
                            }
                        />
                    )}
                </div>
                {type === "thermometer" && (
                    <p className={note}>Then tap the map where it ends.</p>
                )}
            </>
        );
    }

    if (type === "weather") {
        return (
            <>
                <SeekersAt />
                <div className="mx-2 grid shrink-0 grid-cols-3 gap-1">
                    {entries.map((entry) => {
                        const Icon = METRIC_ICONS[entry.value as Metric];
                        return (
                            <Choice
                                key={entry.subject}
                                entry={entry}
                                onPick={pick}
                                className="min-h-14 px-0.5 text-xs"
                            >
                                <Icon aria-hidden className="size-5" />
                                <span className="max-w-full break-words">
                                    {entry.name}
                                </span>
                            </Choice>
                        );
                    })}
                </div>
                <p className={note}>By the weather of now, from the network.</p>
            </>
        );
    }

    const groupOf = (entry: Entry) =>
        CATEGORIES[type].find((x) => x.value === entry.value)?.group ??
        "Places of interest";
    return (
        <>
            <SeekersAt />
            {Object.entries(_.groupBy(entries, groupOf)).map(
                ([group, list]) => (
                    <div key={group} className="flex flex-col gap-1">
                        <Heading>{group}</Heading>
                        <div className="mx-2 grid shrink-0 grid-cols-3 gap-1">
                            {list.map((entry) => (
                                <Choice
                                    key={entry.subject}
                                    entry={entry}
                                    onPick={pick}
                                    className="min-h-14 px-0.5 text-xs"
                                >
                                    <PlaceIcon
                                        value={entry.value as PlaceValue}
                                    />
                                    <span className="max-w-full break-words">
                                        {entry.name}
                                    </span>
                                </Choice>
                            ))}
                        </div>
                    </div>
                ),
            )}
        </>
    );
};

const leftText = (count: number, total: number) =>
    `${count} of ${total} stations`;

/** What this phone's own station would answer: given, not chosen here. */
const Own = ({
    result,
    total,
    waiting,
}: {
    result?: Result;
    total: number | null;
    waiting: boolean;
}) => {
    const answer = result?.answer;
    return (
        <div className="flex flex-col gap-0.5 px-1">
            <span className="text-[13px] text-muted-foreground">
                You would answer
            </span>
            {!answer ? (
                <span className="text-[15px]">
                    {waiting ? "Working…" : "?"}
                </span>
            ) : answer.status !== "ok" ? (
                <span className="text-[15px]">Could not work this out.</span>
            ) : (
                <>
                    <span className="flex items-center gap-1.5 text-[17px] font-semibold leading-tight">
                        <Check className="size-5 shrink-0" aria-hidden />
                        <span className="min-w-0 break-words">
                            {answer.label}
                            {answer.closeCall && " (close call)"}
                        </span>
                    </span>
                    {result.left && total !== null && (
                        <span className="flex items-center gap-1.5 text-[13px] tabular-nums text-muted-foreground">
                            <TrainFront className="size-4" aria-hidden />
                            {leftText(result.left.size, total)} would be left
                        </span>
                    )}
                </>
            )}
        </div>
    );
};

const Compared = ({
    name,
    result,
    total,
    waiting,
}: {
    name: string;
    result?: Result;
    total: number | null;
    waiting: boolean;
}) => {
    const answer = result?.answer;
    return (
        <div className="flex items-start gap-1.5 border-t px-1 pt-1.5 text-[13px] tabular-nums">
            <GitCompare className="size-4 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">
                At {name}:{" "}
                {!answer ? (
                    waiting ? (
                        "Working…"
                    ) : (
                        "?"
                    )
                ) : answer.status !== "ok" ? (
                    "Could not work this out."
                ) : (
                    <>
                        <b className="font-semibold">{answer.label}</b>
                        {answer.closeCall && " (close call)"}
                        {result.left &&
                            total !== null &&
                            `, ${leftText(result.left.size, total)} left`}
                    </>
                )}
            </span>
        </div>
    );
};

/** The first page: what was tried, and what the answers would be. */
export const TryQuestions = () => {
    const state = useStore(hider);
    const { mode, at, list, compare } = useStore(tryState);
    const { stations: places, error } = useStationList();
    const radius = useStore(zoneRadius);
    const unit = useStore(hidingRadiusUnits);
    const map = useStore(mapGeoJSON);
    const possible = useStore(trainStations);
    const { rows, total } = useStore(worked);
    const [failed, setFailed] = useState(false);
    useEffect(() => cancelPick, []);

    const live = useLive();
    useEffect(() => {
        if (mode !== "now" || !live) return;
        const moved =
            !at ||
            turf.distance([at.lng, at.lat], [live.lng, live.lat], {
                units: "meters",
            }) > MOVED_M;
        if (moved) setSeekers("now", live);
    }, [mode, live?.lat, live?.lng, at]);

    useEffect(() => {
        mapOverlays.setKey("tryQuestions", tryOverlays(tryState.get()));
        return () => mapOverlays.setKey("tryQuestions", undefined);
    }, [at, list]);

    const sorted = [...(places ?? [])]
        .map(stationOf)
        .sort((a, b) => a.name.localeCompare(b.name));
    const other = sorted.find(
        (x) => x.id === compare && x.id !== state.station?.id,
    );
    const judged: Judged[] = [
        ...(state.station ? [{ ...state.station, own: true }] : []),
        ...(other ? [{ ...other, own: false }] : []),
    ];
    const judgedKey = JSON.stringify(judged);

    useEffect(() => {
        worked.set({ rows: [], total: null, judged });
        setFailed(false);
        if (!at || !list.length || !judged.length) return;
        const controller = new AbortController();
        const { signal } = controller;
        (async () => {
            let pool = null;
            try {
                pool = await stationPool(signal);
            } catch (e) {
                signal.throwIfAborted();
                console.log(e);
                setFailed(true);
            }
            signal.throwIfAborted();
            const total = pool?.length ?? null;
            const done: Row[] = [];
            for (const tried of list) {
                done.push(
                    await tryOne(tried, at, judged, pool, radius, unit, signal),
                );
                worked.set({ rows: [...done], total, judged });
            }
        })().catch((e) => {
            if (signal.aborted) return;
            console.log(e);
            setFailed(true);
        });
        return () => controller.abort();
    }, [at, list, judgedKey, radius, unit, map, possible]);

    return (
        <>
            <SeekersAt />
            {list.length === 0 ? (
                <Kinds />
            ) : (
                <div className="mx-2 flex shrink-0 gap-1">
                    <button
                        type="button"
                        className={`${primaryClass} min-w-0 flex-1`}
                        onClick={() => openPage("hider", "trypick")}
                    >
                        <Plus className="size-4" aria-hidden />
                        Try a question
                    </button>
                    <label
                        className={cn(
                            actionClass,
                            "relative max-w-[50%] cursor-pointer focus-within:ring-2 focus-within:ring-ring",
                        )}
                    >
                        <GitCompare className="size-4 shrink-0" aria-hidden />
                        <span aria-hidden className="truncate">
                            {other?.name ?? "Compare"}
                        </span>
                        <select
                            aria-label="Compare with another station"
                            className="absolute inset-0 cursor-pointer opacity-0"
                            value={other?.id ?? ""}
                            onChange={(e) => setCompare(e.target.value || null)}
                        >
                            <option value="">
                                {places
                                    ? "Compare with no station"
                                    : "Loading stations…"}
                            </option>
                            {sorted
                                .filter((x) => x.id !== state.station?.id)
                                .map((x) => (
                                    <option key={x.id} value={x.id}>
                                        {x.name}
                                    </option>
                                ))}
                        </select>
                    </label>
                </div>
            )}
            {(error || failed) && (
                <p className={note} role="alert">
                    Could not work this out.
                </p>
            )}
            {!judged.length && list.length > 0 && (
                <p className={note}>
                    Choose your station, or one to compare with, to see answers.
                </p>
            )}
            {list.map((tried) => {
                const row = rows.find((x) => x.key === tried.key);
                return (
                    <section
                        key={tried.key}
                        aria-label={tried.label}
                        className="mx-2 shrink-0 overflow-hidden rounded-md border bg-card"
                    >
                        <div className="flex items-center gap-1 bg-secondary px-1 py-0.5 text-secondary-foreground">
                            <span
                                aria-hidden
                                className="flex size-11 shrink-0 items-center justify-center"
                            >
                                <span className="flex size-9 items-center justify-center rounded-full border border-dashed border-input">
                                    <span className="flex size-7 items-center justify-center rounded-full bg-white text-[15px] font-semibold text-black">
                                        ?
                                    </span>
                                </span>
                            </span>
                            <TypeIcon type={tried.id} className="size-6" />
                            <h3 className="min-w-0 flex-1 break-words pl-1 text-[15px] font-semibold leading-tight">
                                {tried.label}
                            </h3>
                            <button
                                type="button"
                                aria-label={`Remove ${tried.label}`}
                                className="flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                onClick={() => removeTried(tried.key)}
                            >
                                <X aria-hidden className="size-5" />
                            </button>
                        </div>
                        {judged.length > 0 && (
                            <div className="flex flex-col gap-1.5 p-2">
                                {judged.map((station, i) =>
                                    station.own ? (
                                        <Own
                                            key={station.id}
                                            result={row?.results[i]}
                                            total={total}
                                            waiting={!!at}
                                        />
                                    ) : (
                                        <Compared
                                            key={station.id}
                                            name={station.name}
                                            result={row?.results[i]}
                                            total={total}
                                            waiting={!!at}
                                        />
                                    ),
                                )}
                            </div>
                        )}
                    </section>
                );
            })}
            {at &&
                state.station &&
                isInHidingZone(at, state.station, radius, unit) && (
                    <p className={note}>
                        These seekers are in your zone. In the endgame you
                        answer from your spot, not from the station.
                    </p>
                )}
            <Private />
        </>
    );
};

/** More would be too small to count. */
const MOST_DOTS = 12;

/** What all the tried answers would leave. */
export const TryFoot = () => {
    const { rows, total, judged } = useStore(worked);
    const { list } = useStore(tryState);
    if (total === null || !judged.length) return null;
    const all = judged.map((station, i) => ({
        station,
        ...together(rows, i),
    }));
    const own = all[0].left;
    return (
        <div className="flex items-center gap-3 px-4 py-2">
            <div className="min-w-0 flex-1 leading-tight" role="status">
                <h3 className="text-[15px] font-semibold">All together</h3>
                {all.map(
                    ({ station, left, counted }) =>
                        left && (
                            <p
                                key={station.id}
                                className="break-words text-[13px] tabular-nums text-muted-foreground"
                            >
                                {!station.own && `At ${station.name}: `}
                                {leftText(left.size, total)} left
                                {counted < list.length &&
                                    ` (${counted} of ${list.length} questions counted)`}
                            </p>
                        ),
                )}
            </div>
            {own &&
                (total <= MOST_DOTS ? (
                    <span aria-hidden className="flex shrink-0 gap-1">
                        {Array.from({ length: total }, (_, i) => (
                            <span
                                key={i}
                                className={cn(
                                    "size-2.5 rounded-full border-2 max-[359px]:size-2",
                                    i < own.size
                                        ? "border-foreground bg-foreground"
                                        : "border-input",
                                )}
                            />
                        ))}
                    </span>
                ) : (
                    <span
                        aria-hidden
                        className="h-2.5 w-28 shrink-0 overflow-hidden rounded-full border border-input max-[359px]:w-20"
                    >
                        <span
                            className="block h-full bg-foreground"
                            style={{ width: `${(own.size / total) * 100}%` }}
                        />
                    </span>
                ))}
        </div>
    );
};
