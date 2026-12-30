/** What the Stations tab knows of the stations and lines, worked out once. */
import { useStore } from "@nanostores/react";
import { createContext, useContext, useEffect, useMemo, useState } from "react";

import {
    findRuledOut,
    type RuledOut,
    type RuledOutStation,
} from "@/components/hider/ruledOut";
import {
    selectedStation,
    shownStation,
    zoneStatus,
} from "@/components/hider/stationsController";
import { useLines } from "@/components/hider/useLines";
import {
    displayHidingZones,
    disregardedStations,
    trainStations,
} from "@/lib/context";
import { hider } from "@/lib/hider";
import { numbers } from "@/lib/numbering";
import { openPage } from "@/lib/panelPages";
import { curseTitle } from "@/lib/questionStyle";
import { room } from "@/lib/share/roomSession";
import type { StationPlace } from "@/maps/api";
import { allStops, extractStationLabel } from "@/maps/geo-utils";
import { type Line, loadStopOrders } from "@/maps/lines";
import type { Badge } from "@/maps/stopLines";

import { lineEnds, stationsPerLine } from "./linesInPlay";
import { useStopLines } from "./StopLines";

export const nameOf = (place: StationPlace) =>
    String(extractStationLabel(place));
export const idOf = (place: StationPlace) => place.properties.id;
export const byName = (place: StationPlace) => nameOf(place).toLowerCase();

/** Hiders in a room have no say in what the seekers disregard. */
const useDisregard = () => {
    const hiding = useStore(hider).enabled;
    const inRoom = !!useStore(room);
    return !(hiding && inRoom);
};

/** Follows the list of stations still possible; null until worked out. */
const useRuledOut = () => {
    const circles = useStore(trainStations);
    const { state } = useStore(zoneStatus);
    const on = useStore(displayHidingZones);
    const [found, setFound] = useState<RuledOut | null>(null);
    useEffect(() => {
        if (!on) return setFound(null);
        // The last result stays until the list itself is ready
        if (state !== "idle") return;
        const controller = new AbortController();
        findRuledOut(circles, controller.signal)
            .then((next) => !controller.signal.aborted && setFound(next))
            .catch((error) => {
                if (controller.signal.aborted) return;
                console.log("Error in ruled out stations:", error);
                setFound(null);
            });
        return () => controller.abort();
    }, [circles, state, on]);
    return found;
};

/** The way and the stops in order of trains and trams, by line id. */
const useOrders = (lines: Line[] | null) => {
    const [orders, setOrders] = useState(new Map<string, string[]>());
    useEffect(() => {
        if (!lines) return;
        const controller = new AbortController();
        // Buses are many and shown by number only
        loadStopOrders(
            lines.filter((x) => x.mode !== "bus"),
            controller.signal,
        )
            .then((found) => !controller.signal.aborted && setOrders(found))
            // The numbers alone still work
            .catch(() => {});
        return () => controller.abort();
    }, [lines]);
    return orders;
};

export type Out = {
    /** Such as "Question 2". */
    why: string;
    /** Part of the zone is still open: maybe ruled out too early. */
    partly?: boolean;
    disregarded?: boolean;
    earlier?: RuledOutStation["earlier"];
};

export const useStationData = () => {
    const { stations: places, lines, ...loading } = useLines();
    const failed = loading.failed || loading.noStations;
    const retry = loading.noStations ? loading.reload : loading.retry;
    const circles = useStore(trainStations);
    const on = useStore(displayHidingZones);
    const { state } = useStore(zoneStatus);
    const disregarded = useStore(disregardedStations);
    const controls = useDisregard();
    const numberOf = useStore(numbers);
    const badgesOf = useStopLines(places, lines);
    const found = useRuledOut();
    const orders = useOrders(lines);

    const byLines = useMemo(() => {
        const ends = new Map<string, string>();
        for (const [id, order] of orders) {
            ends.set(id, places ? lineEnds(order, places) : "");
        }
        return ends;
    }, [orders, places]);

    /** Null while it is not worked out which are possible. */
    const known = on && (circles.length > 0 || state === "idle");
    const left = useMemo(() => {
        const off = new Set(controls ? disregarded : []);
        return circles
            .map((x) => x.properties)
            .filter((x) => !off.has(idOf(x)));
    }, [circles, disregarded, controls]);
    const off = useMemo(
        () =>
            controls
                ? circles
                      .map((x) => x.properties)
                      .filter((x) => disregarded.includes(idOf(x)))
                : [],
        [circles, disregarded, controls],
    );

    const out = useMemo(() => {
        const all = new Map<string, Out>();
        for (const [groups, partly] of [
            [found?.byLocation ?? [], true],
            [found?.fully ?? [], false],
        ] as const) {
            for (const { question, stations } of groups) {
                const why =
                    curseTitle(question) ??
                    `Question ${numberOf.get(question.key) ?? ""}`.trim();
                for (const { place, earlier } of stations) {
                    all.set(idOf(place), { why, partly, earlier });
                }
            }
        }
        for (const place of circles) all.delete(idOf(place.properties));
        for (const place of off) {
            all.set(idOf(place), { why: "Disregarded", disregarded: true });
        }
        return all;
    }, [found, off, circles, numberOf]);
    const possible = useMemo(() => new Set(left.map(idOf)), [left]);

    const counts = useMemo(
        () =>
            lines && known && state !== "error"
                ? stationsPerLine(lines, circles, controls ? disregarded : [])
                : null,
        [lines, circles, known, state, disregarded, controls],
    );

    return {
        /** All of the game, ruled out or not. */
        places,
        lines,
        failed,
        retry,
        badgesOf,
        /** Whether the app works out what is possible at all. */
        on,
        known,
        left,
        possible,
        disregarded: off,
        controls,
        found,
        out,
        /** Stations still possible, by line id. */
        counts,
        /** "Wiltz to Luxembourg", by line id. */
        ends: byLines,
        orders,
    };
};

export type StationData = ReturnType<typeof useStationData> & {
    badgesOf: (place: StationPlace) => Badge[];
};

export const StationContext = createContext<StationData | null>(null);
export const useData = () => useContext(StationContext)!;

/** Shows a station on the map, and all about it below. */
export const openStation = (place: StationPlace) => {
    const id = idOf(place);
    if (trainStations.get().some((x) => idOf(x.properties) === id)) {
        // Its zone comes along, and with it the mark
        selectedStation.set(id);
    } else {
        const [lng, lat] = place.geometry.coordinates;
        shownStation.set({ id, name: nameOf(place), lat, lng });
    }
    // Half height leaves the map in sight
    openPage("stations", "station", "half");
};

/** The stations of a line, in the order it serves them as far as known. */
export const alongLine = (
    line: { id: string; stops?: Set<string> },
    places: StationPlace[],
    badgesOf: (place: StationPlace) => Badge[],
    order: string[],
) => {
    const position = new Map(order.map((id, i) => [id, i]));
    const rank = (place: StationPlace) =>
        Math.min(
            ...allStops([place]).map((x) => position.get(idOf(x)) ?? Infinity),
        );
    return places
        .filter((place) =>
            line.stops
                ? allStops([place]).some((x) => line.stops!.has(idOf(x)))
                : badgesOf(place).some((x) => x.id === line.id),
        )
        .map((place) => ({ place, at: rank(place), name: byName(place) }))
        .sort((a, b) =>
            a.at === b.at ? a.name.localeCompare(b.name) : a.at < b.at ? -1 : 1,
        )
        .map(({ place, at }) => ({ place, inOrder: at < Infinity }));
};
