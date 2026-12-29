/**
 * For hiders: try questions the seekers may ask. All of it stays on this
 * phone; see `tryQuestions.ts`. Nothing runs while folded.
 */
import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import { ChevronDown, ChevronRight, X } from "lucide-react";
import { useEffect, useState } from "react";

import { LineChoice } from "@/components/cards/LineChoice";
import { useEdition } from "@/components/cards/shared";
import { Segmented } from "@/components/ui/segmented";
import { hidingRadiusUnits, mapGeoJSON, trainStations } from "@/lib/context";
import {
    catalog,
    type Entry,
    listQuestions,
    stateText,
    useAsked,
} from "@/lib/game/catalog";
import { houseRules, sizeNow } from "@/lib/game/ledger";
import { seekersAt } from "@/lib/game/travelAgent";
import { hider, hidesLocation } from "@/lib/hider";
import { mapOverlays } from "@/lib/mapOverlays";
import { QUESTION_LABELS } from "@/lib/questionStyle";
import { clockTick, serverNow } from "@/lib/share/endgame";
import { players } from "@/lib/share/gameRoom";
import {
    addTried,
    removeTried,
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
import { zoneRadius } from "@/lib/zoneRadius";
import { isInHidingZone } from "@/maps/hiderAnswer";
import { isLineQuestion, lineText } from "@/maps/lines";

import { actionClass, inputClass } from "./styles";
import {
    cancelPick,
    pickOnMap,
    stationOf,
    useStationList,
} from "./useStationList";

const TYPES = [
    "radius",
    "thermometer",
    "matching",
    "measuring",
    "tentacles",
] as const;

/** Jumps of the seekers' GPS smaller than this change nothing. */
const MOVED_M = 100;

const note = "text-[13px] leading-snug text-muted-foreground";

const Body = () => {
    const state = useStore(hider);
    const { mode, at, list, compare } = useStore(tryState);
    const everyone = useStore(players);
    useStore(clockTick);
    const { stations: places, error } = useStationList();
    const radius = useStore(zoneRadius);
    const unit = useStore(hidingRadiusUnits);
    const map = useStore(mapGeoJSON);
    const possible = useStore(trainStations);
    const edition = useEdition();
    const size = useStore(sizeNow);
    const rules = useStore(houseRules);
    const game = useAsked();
    const [lineFor, setLineFor] = useState<Entry | null>(null);
    const [rows, setRows] = useState<Row[]>([]);
    const [total, setTotal] = useState<number | null>(null);
    const [failed, setFailed] = useState(false);

    const live = seekersAt(everyone, serverNow());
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
    const judged: (Station & { own: boolean })[] = [
        ...(state.station ? [{ ...state.station, own: true }] : []),
        ...(other ? [{ ...other, own: false }] : []),
    ];
    const judgedKey = JSON.stringify(judged);

    useEffect(() => {
        setRows([]);
        setTotal(null);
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
            setTotal(pool?.length ?? null);
            const done: Row[] = [];
            for (const tried of list) {
                done.push(
                    await tryOne(tried, at, judged, pool, radius, unit, signal),
                );
                setRows([...done]);
            }
        })().catch((e) => {
            if (signal.aborted) return;
            console.log(e);
            setFailed(true);
        });
        return () => controller.abort();
    }, [at, list, judgedKey, radius, unit, map, possible]);

    const entries = listQuestions(
        catalog(
            edition,
            size,
            at ?? state.station ?? undefined,
            undefined,
            rules,
        ),
        game,
    ).filter((x) => x.type !== "photo");

    const add = (entry: Entry, line?: string) => {
        if (entry.type === "thermometer") {
            pickOnMap("Tap where the thermometer ends", (lat, lng) =>
                addTried(
                    entry,
                    entry.label,
                    triedData(entry, { end: { lat, lng } }),
                ),
            );
            return;
        }
        const data = triedData(entry, { line });
        addTried(
            entry,
            line
                ? `${entry.label}, ${lineText({ type: entry.value!, line })}`
                : entry.label,
            data,
        );
    };

    const choose = (subject: string) => {
        const entry = entries.find((x) => x.subject === subject);
        if (!entry) return;
        const line =
            entry.type === "matching" &&
            isLineQuestion({ id: "matching", data: { type: entry.value } });
        setLineFor(line ? entry : null);
        if (!line) add(entry);
    };

    const all = judged.map((_, i) => together(rows, i));
    const nameOf = (station: (typeof judged)[number]) =>
        station.own ? "You would answer" : `At ${station.name}`;

    return (
        <div className="flex flex-col gap-3">
            <p className={note}>Only on this phone. Nothing is sent.</p>

            <div className="flex flex-col gap-1">
                <h3 className="text-[13px] font-semibold">Seekers are at</h3>
                <Segmented
                    label="Seekers are at"
                    value={mode}
                    options={[
                        { value: "now", label: "Where they are now" },
                        { value: "tap", label: "Tap the map" },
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
                <p className={note} role="status">
                    {mode === "now"
                        ? live
                            ? `With ${live.name}${live.old ? " (old position)" : ""}.`
                            : "No seeker location is shared. Tap the map instead."
                        : at
                          ? `At ${at.lat.toFixed(4)}, ${at.lng.toFixed(4)}.`
                          : "Tap the map where you expect them."}
                </p>
            </div>

            <label className="flex flex-col gap-1 text-[13px] font-semibold">
                Add a question
                <select
                    className={inputClass}
                    value=""
                    disabled={!at}
                    onChange={(e) => choose(e.target.value)}
                >
                    <option value="">
                        {at ? "Choose…" : "First say where the seekers are"}
                    </option>
                    {TYPES.map((type) => {
                        const own = entries.filter((x) => x.type === type);
                        return (
                            own.length > 0 && (
                                <optgroup
                                    key={type}
                                    label={QUESTION_LABELS[type]}
                                >
                                    {own.map((entry) => {
                                        const said = stateText(entry.state);
                                        return (
                                            <option
                                                key={entry.subject}
                                                value={entry.subject}
                                            >
                                                {entry.label}
                                                {said && ` (${said})`}
                                            </option>
                                        );
                                    })}
                                </optgroup>
                            )
                        );
                    })}
                </select>
            </label>
            {lineFor && at && (
                <LineChoice
                    type={lineFor.value!}
                    at={at}
                    onPick={(line) => {
                        add(lineFor, line);
                        setLineFor(null);
                    }}
                />
            )}

            <label className="flex flex-col gap-1 text-[13px] font-semibold">
                Compare with another station
                <select
                    className={inputClass}
                    value={other?.id ?? ""}
                    onChange={(e) => setCompare(e.target.value || null)}
                >
                    <option value="">
                        {places ? "None" : "Loading stations…"}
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

            {list.length > 0 && (
                <ul className="flex flex-col divide-y divide-border">
                    {list.map((tried) => {
                        const row = rows.find((x) => x.key === tried.key);
                        return (
                            <li key={tried.key} className="flex gap-2 py-1">
                                <div className="min-w-0 flex-1 break-words text-[13px] leading-snug">
                                    <b className="block text-[15px]">
                                        {tried.label}
                                    </b>
                                    {judged.map((station, i) => {
                                        const result = row?.results[i];
                                        const answer = result?.answer;
                                        return (
                                            <span
                                                key={station.id}
                                                className="block"
                                            >
                                                {nameOf(station)}:{" "}
                                                {!answer ? (
                                                    at ? (
                                                        "Working…"
                                                    ) : (
                                                        "?"
                                                    )
                                                ) : answer.status !== "ok" ? (
                                                    "Could not work this out."
                                                ) : (
                                                    <>
                                                        <b>{answer.label}</b>
                                                        {answer.closeCall &&
                                                            " (close call)"}
                                                        {result.left &&
                                                            total !== null &&
                                                            `. ${result.left.size} of ${total} stations left`}
                                                    </>
                                                )}
                                            </span>
                                        );
                                    })}
                                </div>
                                <button
                                    type="button"
                                    aria-label={`Remove ${tried.label}`}
                                    className={`${actionClass} min-w-11 shrink-0 self-center`}
                                    onClick={() => removeTried(tried.key)}
                                >
                                    <X aria-hidden className="size-4" />
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}

            {total !== null &&
                all.map(
                    ({ left, counted }, i) =>
                        left && (
                            <p
                                key={judged[i].id}
                                className="text-[15px] font-semibold"
                            >
                                All together
                                {judged[i].own
                                    ? ""
                                    : ` at ${judged[i].name}`}: {left.size} of{" "}
                                {total} stations left
                                {counted < list.length &&
                                    ` (${counted} of ${list.length} questions counted)`}
                            </p>
                        ),
                )}
            {at &&
                state.station &&
                isInHidingZone(at, state.station, radius, unit) && (
                    <p className={note}>
                        These seekers are in your zone. In the endgame you
                        answer from your spot, not from the station.
                    </p>
                )}
        </div>
    );
};

export function TryQuestions({
    defaultOpen = false,
}: {
    defaultOpen?: boolean;
}) {
    const { enabled } = useStore(hider);
    const hidden = useStore(hidesLocation);
    const [open, setOpen] = useState(defaultOpen);
    if (!enabled || hidden) return null;
    const Chevron = open ? ChevronDown : ChevronRight;
    return (
        <section className="flex flex-col gap-2">
            <button
                type="button"
                aria-expanded={open}
                className={`${actionClass} w-full justify-start`}
                onClick={() => {
                    if (open) cancelPick();
                    setOpen(!open);
                }}
            >
                <Chevron aria-hidden className="size-4 shrink-0" />
                Try questions
            </button>
            {open && <Body />}
        </section>
    );
}
