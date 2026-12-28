import * as turf from "@turf/turf";
import * as L from "leaflet";

import { focusedQuestion, panel, panelSize } from "@/lib/appearance";
import { animateMapMovements, questions } from "@/lib/context";
import { currentAnswerId } from "@/maps/answers";
import { findReference } from "@/maps/reference";
import type { Question } from "@/maps/schema";

/** Height of the bar lying over the top of the map. */
export const TOP_INSET = 56;
/** Height of the half sheet, as in PanelSheet. */
const SHEET = 0.55;

const isPhone = () => window.innerWidth < 768;

/** Pixels at the bottom of the map which the sheet hides. */
export const coveredHeight = (map: L.Map) =>
    isPhone() && panel.get() !== "map" && panelSize.get() === "half"
        ? map.getSize().y * SHEET
        : 0;

/** However much lies over the map, this much of its height counts as free. */
const LEAST_FREE = 60;

/** What lies over the top of the map: its bars, cards and corner buttons. */
const coversOfTop = () => {
    const bar = document.querySelector('[data-tutorial-id="role-switch"]')
        ?.parentElement?.parentElement;
    return [
        ...(bar?.children ?? []),
        ...document.querySelectorAll(
            ".jl-endgame, .jl-bar, .jl-corner-row .leaflet-control",
        ),
    ];
};

/** How far the bars and cards reach from the top and bottom of the map. */
export const coversOf = (map: L.Map, sheet = coveredHeight(map)) => {
    const box = map.getContainer().getBoundingClientRect();
    const heights = (elements: Element[], from: (rect: DOMRect) => number) =>
        elements
            .map((element) => element.getBoundingClientRect())
            .filter((rect) => rect.width > 0 && rect.height > 0)
            .map(from);
    const top = Math.max(
        0,
        ...heights(coversOfTop(), (rect) => rect.bottom - box.top),
    );
    const card = document.querySelector('[aria-label="Set up the game"]');
    const bottom = Math.max(
        sheet,
        ...heights(card ? [card] : [], (rect) => box.bottom - rect.top),
    );
    return { top, bottom };
};

/** Pixels hidden at the top and bottom of the map; a part is always free. */
export const hiddenPart = (map: L.Map, sheet = coveredHeight(map)) => {
    const { top, bottom } = coversOf(map, sheet);
    const room = Math.max(0, map.getSize().y - LEAST_FREE);
    // The sheet stays where it is; the cards at the top come and go
    const low = Math.min(bottom, room);
    return { top: Math.min(top, room - low), bottom: low };
};

/** How far the middle of the free part lies above the map's middle. */
const offsetOf = ({ top, bottom }: { top: number; bottom: number }) =>
    (bottom - top) / 2;

/** Told of moves made by `bringIntoView`. */
const views = new WeakMap<L.Map, (offset: number) => void>();
/** The newest move of a map; older ones which still wait are dropped. */
const moves = new WeakMap<L.Map, number>();
const nextMove = (map: L.Map) => {
    const move = (moves.get(map) ?? 0) + 1;
    moves.set(map, move);
    return move;
};

/** Panels and cards take their size first. */
const SETTLE_MS = 250;
/** A strip above the map may still grow while its lines load. */
const GROW_MS = 3000;

/** Puts a place in the middle of what nothing covers. */
export const bringIntoView = (
    map: L.Map,
    bounds: L.LatLngBounds,
    { zoom, maxZoom = 17 }: { zoom?: number; maxZoom?: number } = {},
) => {
    const mine = nextMove(map);
    const go = (animate: boolean) => {
        if (moves.get(map) !== mine) return;
        // Leaflet drops view changes while it animates a zoom
        if ((map as any)._animatingZoom) {
            map.once("zoomend", () => setTimeout(() => go(animate)));
            return;
        }
        const hidden = hiddenPart(map);
        const to =
            zoom ??
            Math.min(
                maxZoom,
                Math.max(
                    map.getBoundsZoom(
                        bounds,
                        false,
                        L.point(24, hidden.top + hidden.bottom + 16),
                    ),
                    // In a narrow gap the middle matters more than the edge
                    map.getBoundsZoom(bounds) - 1,
                ),
            );
        const offset = offsetOf(hidden);
        views.get(map)?.(offset);
        map.setView(
            map.unproject(
                map.project(bounds.getCenter(), to).add([0, offset]),
                to,
            ),
            to,
            { animate },
        );
    };
    setTimeout(() => {
        go(animateMapMovements.get());
        // The corner buttons find their place first
        const again = () => setTimeout(() => go(false), 60);
        const stop = () => void nextMove(map);
        map.on("resize", again);
        map.once("dragstart", stop);
        setTimeout(() => {
            map.off("resize", again);
            map.off("dragstart", stop);
        }, GROW_MS);
    }, SETTLE_MS);
};

const pointsOf = (question: Question): L.LatLng[] => {
    const data = question.data as any;
    return question.id === "thermometer"
        ? [L.latLng(data.latA, data.lngA), L.latLng(data.latB, data.lngB)]
        : [L.latLng(data.lat, data.lng)];
};

/**
 * Keeps what matters in the part of the map the sheet leaves visible: the
 * centre when panels open and close, and a chosen question.
 */
export const attachView = (map: L.Map) => {
    /** The covered height the current view is shifted for, and by how much. */
    let applied = 0;
    let shift = 0;
    let panned = false;
    /** The chosen question, until the user pans or changes a question. */
    let held: { key: number; zoomToReach: boolean } | null = null;
    let reference: L.LatLng | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let run = 0;
    /** The zone fitted beside a sheet, until anything else moves the map. */
    let beside: { bounds: L.LatLngBoundsExpression; zoom: number } | null =
        null;
    let flying = false;

    const covered = () => {
        // A full sheet hides everything: aim for the half sheet it opens from
        const full =
            isPhone() && panel.get() !== "map" && panelSize.get() === "full";
        return full ? map.getSize().y * SHEET : coveredHeight(map);
    };

    const onSheet = () => {
        if (panel.get() !== "map" && panelSize.get() === "full") return;
        const next = coveredHeight(map);
        if (next === applied) return;
        const zone = beside;
        if (next === 0 && zone) {
            beside = null;
            // Zoomed by hand it stays as it is
            if (flying || map.getZoom() === zone.zoom) {
                fitVisible(zone.bounds, false);
                return;
            }
        }
        if (next === 0 && panned) {
            applied = shift = 0;
            return;
        }
        if (applied === 0) panned = false;
        const offset = next ? offsetOf(hiddenPart(map)) : 0;
        const delta = offset - shift;
        applied = next;
        shift = offset;
        map.panBy([0, delta], { animate: false });
    };

    const apply = () => {
        clearTimeout(timer);
        if (!held) return;
        // Leaflet drops view changes while it animates a zoom
        if ((map as any)._animatingZoom) {
            map.once("zoomend", () => (timer = setTimeout(apply)));
            return;
        }
        const question = questions.get().find((q) => q.key === held!.key);
        if (!question || question.data.hidden) return;

        const data = question.data as any;
        const points = pointsOf(question);
        const bounds = L.latLngBounds(points);
        const center = bounds.getCenter();
        if (
            held.zoomToReach &&
            (question.id === "radius" || question.id === "tentacles")
        ) {
            const metres = turf.convertLength(data.radius, data.unit, "meters");
            bounds.extend(center.toBounds(2 * metres));
        }
        if (held.zoomToReach && reference) {
            // Mirrored too, so that the pin stays in the middle
            bounds.extend(reference);
            bounds.extend([
                2 * center.lat - reference.lat,
                2 * center.lng - reference.lng,
            ]);
        }

        nextMove(map);
        beside = null;
        const hidden = hiddenPart(map, covered());
        let zoom = map.getZoom();
        if (!bounds.getSouthWest().equals(bounds.getNorthEast())) {
            const fit = Math.min(
                17,
                map.getBoundsZoom(
                    bounds,
                    false,
                    L.point(
                        80,
                        Math.min(
                            hidden.top + hidden.bottom + 80,
                            map.getSize().y - 30,
                        ),
                    ),
                ),
            );
            zoom = held.zoomToReach ? fit : Math.min(zoom, fit);
        }
        shift = offsetOf(hidden);
        const target = map.project(center, zoom).add([0, shift]);
        applied = covered();
        panned = false;
        map.setView(map.unproject(target, zoom), zoom, {
            animate: !window.matchMedia("(prefers-reduced-motion: reduce)")
                .matches,
        });
    };

    const focus = (key: number | null) => {
        clearTimeout(timer);
        const current = ++run;
        held = null;
        reference = null;
        if (key === null) return;
        // The panel opens right after the focus is set
        timer = setTimeout(() => {
            held = { key, zoomToReach: panel.get() === "map" };
            apply();

            const question = questions.get().find((q) => q.key === key);
            if (!held.zoomToReach || !question) return;
            findReference(question)
                .then((found) => {
                    if (current !== run || !held || !found?.point) return;
                    reference = L.latLng(found.point.lat, found.point.lng);
                    apply();
                })
                .catch((error) => console.log(error));
        }, 50);
    };

    const release = () => {
        held = null;
        run++;
    };
    const onDrag = () => {
        panned = true;
        beside = null;
        release();
    };

    const answersNow = () =>
        questions
            .get()
            .map((q) => `${q.key}:${currentAnswerId(q)}`)
            .join();
    let answers = answersNow();
    const onQuestions = () => {
        const next = answersNow();
        // After an answer the map goes to what remains, so a question which
        // was about to be shown must not take the view back
        if (next !== answers) clearTimeout(timer);
        answers = next;
        release();
    };

    /** The view before something else was fitted. */
    let before: { center: L.LatLng; zoom: number } | null = null;
    let fits = 0;
    const fitVisible = (
        bounds: L.LatLngBoundsExpression,
        animate: boolean,
        isZone = false,
    ) => {
        const mine = ++fits;
        beside = null;
        // Leaflet drops view changes while it animates a zoom
        if ((map as any)._animatingZoom) {
            map.once("zoomend", () =>
                setTimeout(() => {
                    if (mine === fits) fitVisible(bounds, animate, isZone);
                }),
            );
            return;
        }
        nextMove(map);
        const hidden = hiddenPart(map, covered());
        const options: L.FitBoundsOptions = {
            paddingTopLeft: [0, hidden.top],
            paddingBottomRight: [0, hidden.bottom],
        };
        applied = covered();
        shift = offsetOf(hidden);
        panned = false;
        if (isZone && applied) {
            const padding = L.point(0, hidden.top + hidden.bottom);
            beside = {
                bounds,
                zoom: map.getBoundsZoom(
                    L.latLngBounds(bounds as any),
                    false,
                    padding,
                ),
            };
            flying = true;
            map.once("moveend", () => (flying = false));
        }
        if (animate) map.flyToBounds(bounds, options);
        else map.fitBounds(bounds, options);
    };

    views.set(map, (offset) => {
        clearTimeout(timer);
        release();
        beside = null;
        applied = coveredHeight(map);
        shift = offset;
        panned = false;
    });

    const stops = [
        focusedQuestion.listen(focus),
        panel.listen(onSheet),
        panelSize.listen(onSheet),
        questions.listen(onQuestions),
    ];
    map.on("dragstart", onDrag);

    return {
        /** Zooms to the game area, unless a chosen question is being shown. */
        autoZoom(bounds: L.LatLngBoundsExpression, animate: boolean) {
            if (held) {
                apply();
                return;
            }
            fitVisible(bounds, animate);
        },
        /** Fits these bounds whatever was shown, and remembers the view. */
        fit(bounds: L.LatLngBoundsExpression, animate: boolean) {
            clearTimeout(timer);
            release();
            before ??= { center: map.getCenter(), zoom: map.getZoom() };
            fitVisible(bounds, animate, true);
        },
        /** At once, and with no way back to what was shown before. */
        showAll(bounds: L.LatLngBoundsExpression) {
            clearTimeout(timer);
            release();
            before = null;
            // Not `map.stop()`: its own zoom would win over this one
            fitVisible(bounds, false);
        },
        /** Goes back to the view from before `fit`. */
        restore() {
            beside = null;
            if (before) {
                map.setView(before.center, before.zoom, { animate: false });
            }
            before = null;
        },
        destroy() {
            fits++;
            nextMove(map);
            views.delete(map);
            clearTimeout(timer);
            run++;
            stops.forEach((stop) => stop());
            map.off("dragstart", onDrag);
        },
    };
};
