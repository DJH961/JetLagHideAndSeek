import * as L from "leaflet";
import { atom } from "nanostores";

import { focusedQuestion } from "@/lib/appearance";
import {
    disabledStations,
    disregardedStations,
    questions,
    trainStations,
} from "@/lib/context";
import { stationSearch } from "@/lib/searchStation";
import type { StationPlace } from "@/maps/api";
import { allStops } from "@/maps/geo-utils";
import {
    askedAbout,
    isLineQuestion,
    type Line,
    loadStopOrder,
} from "@/maps/lines";
import type { Question } from "@/maps/schema";
import { loadStations } from "@/maps/stations";

/** Holds the dots of all stations, dimmed while a line is shown. */
export const STATION_PANE = "jl-stations";
const LINE_PANE = "jl-lines";
/** More lines than this hide the map instead of explaining it. */
const MOST_LINES = 12;
const NO_COLOR = "#1B2633";

/** How many of the stations still possible a question's line reaches. */
export const lineReach = atom<{
    key: number;
    reached: number;
    total: number;
} | null>(null);

export const stationPane = (map: L.Map) => {
    const pane = map.getPane(STATION_PANE) ?? map.createPane(STATION_PANE);
    pane.style.zIndex = "410";
    return STATION_PANE;
};

const chosen = (question: Question) =>
    isLineQuestion(question) && !!(question.data as { line?: string }).line;

/** The question in focus, else the newest one without an answer. */
const target = () => {
    // While one station is searched, only its dots are drawn
    if (stationSearch.get()) return null;
    const list = questions.get().filter((q) => !q.data.hidden);
    const focus = list.find((q) => q.key === focusedQuestion.get());
    const question =
        focus ?? list.findLast((q) => q.data.answered === false) ?? null;
    return question && chosen(question) ? question : null;
};

const at = ({ geometry }: StationPlace): L.LatLngTuple => [
    geometry.coordinates[1],
    geometry.coordinates[0],
];

/** Draws the seekers' lines of a line question and the stations they reach. */
export const attachLineOverlay = (map: L.Map) => {
    stationPane(map);
    map.createPane(LINE_PANE).style.zIndex = "415";
    const layers = L.layerGroup().addTo(map);
    let request: AbortController | null = null;
    let shown = "";

    const clear = () => {
        layers.clearLayers();
        lineReach.set(null);
        map.getPane(STATION_PANE)!.style.opacity = "";
    };

    const drawLine = (line: Line, route: L.LatLngTuple[]) => {
        if (route.length < 2) return;
        const color = line.color ?? NO_COLOR;
        for (const style of [
            { color: "#fff", weight: 8 },
            { color, weight: 4 },
        ]) {
            layers.addLayer(
                L.polyline(route, {
                    ...style,
                    pane: LINE_PANE,
                    interactive: false,
                }),
            );
        }
        const name = document.createElement("span");
        name.textContent = line.ref;
        layers.addLayer(
            L.marker(route[Math.floor(route.length / 2)], {
                interactive: false,
                keyboard: false,
                icon: L.divIcon({
                    className: "jl-label",
                    iconSize: [36, 22],
                    html: name,
                }),
            }),
        );
    };

    const draw = async (question: Question, signal: AbortSignal) => {
        const places = await loadStations(signal);
        const asked = await askedAbout(places, question.data as any, signal);
        if (signal.aborted) return;
        if (!asked) return clear();

        const lines = asked.lines.length <= MOST_LINES ? asked.lines : [];
        const position = new Map(
            allStops(places).map((x) => [x.properties.id, at(x)]),
        );
        const routes = await Promise.all(
            lines.map((line) =>
                // Without the order, only its stations are marked
                loadStopOrder(line, signal).catch(() => [] as string[]),
            ),
        );
        if (signal.aborted) return;

        const possible = trainStations.get().map((x) => x.properties);
        const out = new Set(disregardedStations.get());
        const stations = (possible.length > 0 ? possible : places).filter(
            (place) => !out.has(place.properties.id),
        );
        const reached = stations.filter((place) =>
            asked.stops.has(place.properties.id),
        );

        clear();
        lines.forEach((line, i) =>
            drawLine(
                line,
                routes[i].flatMap((id) => {
                    const point = position.get(id);
                    return point ? [point] : [];
                }),
            ),
        );
        const color = (lines.length === 1 && lines[0].color) || NO_COLOR;
        for (const place of reached) {
            layers.addLayer(
                L.circleMarker(at(place), {
                    pane: LINE_PANE,
                    radius: 5,
                    color,
                    weight: 3,
                    fillColor: "#fff",
                    fillOpacity: 1,
                    interactive: false,
                }),
            );
        }
        map.getPane(STATION_PANE)!.style.opacity = "0.3";
        lineReach.set({
            key: question.key,
            reached: reached.length,
            total: stations.length,
        });
    };

    const update = () => {
        const question = target();
        const { type, line } = (question?.data ?? {}) as Record<string, string>;
        const next = question
            ? JSON.stringify([
                  question.key,
                  type,
                  line,
                  trainStations.get().map((x) => x.properties.properties.id),
                  disabledStations.get(),
                  disregardedStations.get(),
              ])
            : "";
        if (next === shown) return;
        shown = next;
        request?.abort();
        if (!question) return clear();
        request = new AbortController();
        const { signal } = request;
        draw(question, signal).catch((error) => {
            if (signal.aborted) return;
            // The question itself still works; tried again after a change
            console.log(error);
            shown = "";
            clear();
        });
    };

    const stops = [
        questions.listen(update),
        focusedQuestion.listen(update),
        trainStations.listen(update),
        disabledStations.listen(update),
        disregardedStations.listen(update),
        stationSearch.listen(update),
    ];
    update();

    return () => {
        stops.forEach((stop) => stop());
        request?.abort();
        clear();
        layers.remove();
        map.getPane(LINE_PANE)?.remove();
        delete (map as any)._panes[LINE_PANE];
    };
};
