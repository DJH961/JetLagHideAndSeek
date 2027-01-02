import { persistentAtom } from "@nanostores/persistent";
import * as L from "leaflet";
import { atom } from "nanostores";

import { awayDrafts } from "@/components/cards/holding";
import { focusedQuestion, showColourWords } from "@/lib/appearance";
import { colourName } from "@/lib/colourName";
import {
    disabledStations,
    disregardedStations,
    questions,
    trainStations,
} from "@/lib/context";
import { closedKeys } from "@/lib/game/ledger";
import { stationSearch } from "@/lib/searchStation";
import type { StationPlace } from "@/maps/api";
import { areaWay, linesWith, type LineWay } from "@/maps/areaLines";
import { allStops } from "@/maps/geo-utils";
import {
    askedAbout,
    isLineQuestion,
    type Line,
    type LineMode,
    lineText,
    loadLines,
    loadStopOrder,
    loadStopOrders,
    ownLines,
} from "@/maps/lines";
import { loadLineShapes } from "@/maps/lineShapes";
import type { Question } from "@/maps/schema";
import { loadStations } from "@/maps/stations";

/** Holds the dots of all stations, dimmed while a line is shown. */
export const STATION_PANE = "jl-stations";
const LINE_PANE = "jl-lines";
/** The lines the user switched on, below those of a question. */
const SHOWN_PANE = "jl-shown-lines";
/** Their names, above every line. */
const TAG_PANE = "jl-line-tags";
/** More lines than this hide the map instead of explaining it. */
const MOST_LINES = 12;
const NO_COLOR = "#1B2633";

/** How many of the stations still possible a question's line reaches. */
export const lineReach = atom<{
    key: number;
    reached: number;
    total: number;
} | null>(null);

/** Ids of the lines switched on in the Stations panel, kept on this phone. */
export const shownLines = persistentAtom<string[]>("shownLines", [], {
    encode: JSON.stringify,
    decode: JSON.parse,
});
/** Set when a switched on line could not be drawn in full. */
export const shownLinesFailed = atom(false);
export const shownLinesRetry = atom(0);

export const stationPane = (map: L.Map) => {
    const pane = map.getPane(STATION_PANE) ?? map.createPane(STATION_PANE);
    pane.style.zIndex = "410";
    return STATION_PANE;
};

/** " (dark blue)" where colours are written out, else nothing. */
const colourNote = (line: Line) => {
    const word = showColourWords.get() && colourName(line.color);
    return word ? ` (${word})` : "";
};

const chosen = (question: Question) =>
    isLineQuestion(question) && !!(question.data as { line?: string }).line;

/** The question in focus, else the newest one without an answer. */
const target = () => {
    // While one station is searched, only its dots are drawn
    if (stationSearch.get()) return null;
    const closed = closedKeys.get();
    const list = questions
        .get()
        .filter(
            (q) =>
                !q.data.hidden &&
                !closed.has(q.key) &&
                !awayDrafts.get().has(q.key),
        );
    const focus = list.find((q) => q.key === focusedQuestion.get());
    const question =
        focus ?? list.findLast((q) => q.data.answered === false) ?? null;
    return question && chosen(question) ? question : null;
};

const at = ({ geometry }: StationPlace): L.LatLngTuple => [
    geometry.coordinates[1],
    geometry.coordinates[0],
];

/** `chosen` with these switched on or off. */
export const switched = (chosen: string[], ids: string[], on: boolean) => {
    const others = chosen.filter((x) => !ids.includes(x));
    return on ? [...others, ...ids] : others;
};

/** Of the chosen lines, those which reach into the view. */
export const linesInView = (
    lines: Line[],
    chosen: string[],
    position: Map<string, L.LatLngTuple>,
    view: L.LatLngBounds,
) => {
    const on = new Set(chosen);
    return lines.filter((line) => {
        if (!on.has(line.id)) return false;
        const points = [...line.stops].flatMap((id) => {
            const point = position.get(id);
            return point ? [point] : [];
        });
        return points.length > 0 && view.intersects(L.latLngBounds(points));
    });
};

/** The way of a line along rails and streets, where the app knows it. */
const wayOf = async (line: Line): Promise<LineWay | null> => {
    // The same number outside the shipped lines is another line
    const data = await linesWith(line.route.id);
    return data ? areaWay(data, line.id) : null;
};

/** Lines switched on by the timetable which the map does not have. */
const timetableLine = (id: string): Line => {
    const [mode, ...ref] = id.split(" ");
    return {
        id,
        mode: mode as LineMode,
        ref: ref.join(" "),
        stops: new Set(),
        route: { id: 0, stops: new Map() },
    };
};

/** White below the colour; the main way stands out from its branches. */
const strokes = (
    { main, branches }: LineWay,
    color: string,
    options: L.PolylineOptions,
) => [
    L.polyline(branches, {
        ...options,
        color: "#fff",
        weight: 4.5,
        opacity: 0.85,
    }),
    L.polyline(main, {
        ...options,
        color: "#fff",
        weight: 6,
        opacity: 0.85,
    }),
    L.polyline(branches, { ...options, color, weight: 2.5 }),
    L.polyline(main, { ...options, color, weight: 4 }),
];

/** Only from stop to stop: dashed, as it is not where the line runs. */
const joins = (
    route: L.LatLngTuple[],
    color: string,
    options: L.PolylineOptions,
) =>
    L.polyline(route, {
        ...options,
        color,
        weight: 3,
        opacity: 0.8,
        dashArray: "3 8",
    });

/** The switched on lines in their colours; only those in view are drawn. */
const attachShownLines = (map: L.Map) => {
    const pane = map.createPane(SHOWN_PANE);
    pane.style.zIndex = "412";
    const tags = map.createPane(TAG_PANE);
    // Over the question's lines and the areas
    tags.style.zIndex = "430";
    // A tap on a name is a tap on its line, not on the dot below
    tags.classList.add("leaflet-jl-shown-lines-pane");
    const layers = L.layerGroup().addTo(map);
    // One picture for all: hundreds of long shapes would slow a phone down
    const picture = L.canvas({ pane: SHOWN_PANE, padding: 0.2 });
    picture.on("add", () => {
        // Taps are for the lines and stations, not for the empty picture
        (picture as any)._container.style.pointerEvents = "none";
    });
    const drawn = new Map<
        string,
        {
            group: L.LayerGroup;
            route: L.LatLngTuple[];
            label?: L.Marker;
            /** Only joined from stop to stop, or only its stops. */
            plain: boolean;
        }
    >();
    /** Directions whose way could not be had, until tried again. */
    const noShape = new Set<number>();
    let request: AbortController | null = null;

    /** The number goes where the line is on screen, apart from others. */
    const place = (id: string, index: number) => {
        const entry = drawn.get(id);
        if (!entry?.label) return;
        const view = map.getBounds();
        const seen = entry.route.filter((x) => view.contains(x));
        const points = seen.length > 0 ? seen : entry.route;
        const at = Math.floor((points.length * ((index % 5) + 1)) / 6);
        entry.label.setLatLng(points[at]);
    };

    const add = (
        line: Line,
        way: LineWay | null,
        stops: L.LatLngTuple[],
        ordered: boolean,
    ) => {
        const route = way ? way.main.flat() : stops;
        const color = line.color ?? NO_COLOR;
        const group = L.layerGroup();
        const name = () => {
            const node = document.createElement("b");
            node.textContent =
                lineText({ type: "same-line", line: line.id }) +
                colourNote(line);
            return node;
        };
        const options = {
            pane: SHOWN_PANE,
            renderer: picture,
            interactive: false,
        };
        if (way || ordered) {
            (way
                ? strokes(way, color, options)
                : [joins(route, color, options)]
            ).forEach((x) => group.addLayer(x));
            // Wide and unseen, so that a finger finds the line
            const all = way ? [...way.main, ...way.branches] : [route];
            group.addLayer(
                L.polyline(all, {
                    // Coarser: it only has to be near
                    smoothFactor: 4,
                    pane: SHOWN_PANE,
                    weight: 18,
                    opacity: 0,
                }).bindPopup(name()),
            );
        } else {
            for (const point of route) {
                group.addLayer(
                    L.circleMarker(point, {
                        pane: SHOWN_PANE,
                        radius: 5,
                        color,
                    }).bindPopup(name()),
                );
            }
        }
        const text = document.createElement("span");
        text.textContent = line.ref + colourNote(line);
        text.style.borderColor = color;
        const label = L.marker(route[0], {
            pane: TAG_PANE,
            keyboard: false,
            icon: L.divIcon({
                className: "jl-label",
                iconSize: [36, 22],
                html: text,
            }),
        }).bindPopup(name());
        group.addLayer(label);
        layers.addLayer(group);
        drawn.set(line.id, { group, route, label, plain: !way });
    };

    const update = async () => {
        request?.abort();
        const controller = new AbortController();
        request = controller;
        const { signal } = controller;
        shownLinesFailed.set(false);
        const chosen = shownLines.get();
        for (const [id, entry] of drawn) {
            if (chosen.includes(id)) continue;
            layers.removeLayer(entry.group);
            drawn.delete(id);
        }
        if (chosen.length === 0) return;

        const places = await loadStations(signal);
        const lines = await loadLines(places, signal);
        if (signal.aborted) return;
        const position = new Map(
            allStops(places).map((x) => [x.properties.id, at(x)]),
        );
        const wanted = linesInView(
            lines,
            chosen,
            position,
            map.getBounds().pad(0.2),
        );
        const own = await ownLines(allStops(places));
        if (signal.aborted) return;
        const known = new Set(lines.map((x) => x.id));
        wanted.push(
            ...chosen
                .filter((id) => !known.has(id) && own?.shapes[id])
                .map(timetableLine),
        );
        [...drawn.keys()].forEach(place);
        // Too many numbers would cover the map; a tap still tells the line
        tags.classList.toggle("jl-no-labels", wanted.length > MOST_LINES);
        const missing = wanted.filter((line) => !drawn.has(line.id));
        if (missing.length === 0) return shape(wanted, signal);
        const ways = new Map<string, LineWay>();
        for (const line of missing) {
            const way =
                line.route.id === 0 ? areaWay(own, line.id) : await wayOf(line);
            if (way?.main.length) ways.set(line.id, way);
        }
        const orders = await loadStopOrders(
            missing.filter((line) => !ways.has(line.id)),
            signal,
        ).catch(() => {
            if (!signal.aborted) shownLinesFailed.set(true);
            return new Map<string, string[]>();
        });
        if (signal.aborted) return;
        for (const line of missing) {
            const order = orders.get(line.id) ?? [];
            const ids = order.length > 1 ? order : [...line.stops];
            const route = ids.flatMap((id) => {
                const point = position.get(id);
                return point ? [point] : [];
            });
            const way = ways.get(line.id) ?? null;
            if (!way && route.length === 0) continue;
            add(line, way, route, order.length > 1);
            place(line.id, drawn.size - 1);
        }
        await shape(wanted, signal);
    };

    /** Asks the map server for the ways of lines drawn without one. */
    const shape = async (wanted: Line[], signal: AbortSignal) => {
        const plain = wanted.filter(
            (line) =>
                drawn.get(line.id)?.plain &&
                line.route.id !== 0 &&
                !noShape.has(line.route.id),
        );
        // What an area ships is complete: no map server for its lines
        const unknown: Line[] = [];
        for (const line of plain) {
            if (!(await linesWith(line.route.id))) unknown.push(line);
        }
        if (signal.aborted || unknown.length === 0) return;
        // The dashed joins stay when this fails
        const ways = await loadLineShapes(unknown, signal).catch(() => null);
        if (signal.aborted) return;
        for (const line of unknown) {
            const way = ways?.get(line.id);
            const entry = drawn.get(line.id);
            if (!way || !entry) {
                noShape.add(line.route.id);
                continue;
            }
            const index = [...drawn.keys()].indexOf(line.id);
            layers.removeLayer(entry.group);
            drawn.delete(line.id);
            add(line, way, [], true);
            place(line.id, index);
        }
    };

    const run = () => {
        update().catch((error) => {
            if (request?.signal.aborted) return;
            console.log(error);
            shownLinesFailed.set(true);
        });
    };

    const redraw = () => {
        noShape.clear();
        layers.clearLayers();
        drawn.clear();
        run();
    };
    const stops = [
        shownLines.listen(run),
        shownLinesRetry.listen(redraw),
        showColourWords.listen(redraw),
    ];
    map.on("moveend", run);
    run();

    return () => {
        stops.forEach((stop) => stop());
        map.off("moveend", run);
        request?.abort();
        layers.remove();
        picture.remove();
        pane.remove();
        tags.remove();
        delete (map as any)._panes[SHOWN_PANE];
        delete (map as any)._panes[TAG_PANE];
    };
};

/** Draws the seekers' lines of a line question and the stations they reach. */
export const attachLineOverlay = (map: L.Map) => {
    stationPane(map);
    map.createPane(LINE_PANE).style.zIndex = "415";
    const detachShown = attachShownLines(map);
    const layers = L.layerGroup().addTo(map);
    let request: AbortController | null = null;
    let shown = "";
    /** The question's own lines stand out before the switched on ones. */
    const dimShown = (dim: boolean) => {
        const pane = map.getPane(SHOWN_PANE);
        if (pane) pane.style.opacity = dim ? "0.35" : "";
        // Names only turn pale in their text, so no line shows through
        map.getPane(TAG_PANE)?.classList.toggle("jl-dimmed", dim);
    };

    const clear = () => {
        dimShown(false);
        layers.clearLayers();
        lineReach.set(null);
        map.getPane(STATION_PANE)!.style.opacity = "";
    };

    const drawLine = (
        line: Line,
        way: LineWay | null,
        stops: L.LatLngTuple[],
    ) => {
        const route = way ? way.main.flat() : stops;
        if (route.length < 2) return;
        const color = line.color ?? NO_COLOR;
        const options = { pane: LINE_PANE, interactive: false };
        (way
            ? strokes(way, color, options)
            : [joins(route, color, options)]
        ).forEach((x) => layers.addLayer(x));
        const name = document.createElement("span");
        name.textContent = line.ref + colourNote(line);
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
        const ways = await Promise.all(lines.map(wayOf));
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
                ways[i],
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
        dimShown(true);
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
                  showColourWords.get(),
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
        awayDrafts.listen(update),
        closedKeys.listen(update),
        trainStations.listen(update),
        disabledStations.listen(update),
        disregardedStations.listen(update),
        stationSearch.listen(update),
        showColourWords.listen(update),
    ];
    update();

    return () => {
        stops.forEach((stop) => stop());
        request?.abort();
        clear();
        detachShown();
        layers.remove();
        map.getPane(LINE_PANE)?.remove();
        delete (map as any)._panes[LINE_PANE];
    };
};
