import * as turf from "@turf/turf";
import * as L from "leaflet";

import { focusedQuestion, panel, panelSize } from "@/lib/appearance";
import { questions } from "@/lib/context";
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

/** How far the middle of the visible part lies above the map's middle. */
const offsetFor = (covered: number) =>
    covered ? (covered - TOP_INSET) / 2 : 0;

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
    /** The covered height the current view is shifted for. */
    let applied = 0;
    let panned = false;
    /** The chosen question, until the user pans or changes a question. */
    let held: { key: number; zoomToReach: boolean } | null = null;
    let reference: L.LatLng | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let run = 0;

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
        if (next === 0 && panned) {
            applied = 0;
            return;
        }
        if (applied === 0) panned = false;
        const delta = offsetFor(next) - offsetFor(applied);
        applied = next;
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

        const hidden = covered();
        let zoom = map.getZoom();
        if (!bounds.getSouthWest().equals(bounds.getNorthEast())) {
            const fit = Math.min(
                17,
                map.getBoundsZoom(
                    bounds,
                    false,
                    L.point(80, hidden + TOP_INSET + 80),
                ),
            );
            zoom = held.zoomToReach ? fit : Math.min(zoom, fit);
        }
        const target = map.project(center, zoom).add([0, offsetFor(hidden)]);
        applied = hidden;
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
    const fitVisible = (bounds: L.LatLngBoundsExpression, animate: boolean) => {
        const mine = ++fits;
        // Leaflet drops view changes while it animates a zoom
        if ((map as any)._animatingZoom) {
            map.once("zoomend", () =>
                setTimeout(() => {
                    if (mine === fits) fitVisible(bounds, animate);
                }),
            );
            return;
        }
        const hidden = covered();
        const options: L.FitBoundsOptions = {
            paddingTopLeft: [0, hidden ? TOP_INSET : 0],
            paddingBottomRight: [0, hidden],
        };
        applied = hidden;
        panned = false;
        if (animate) map.flyToBounds(bounds, options);
        else map.fitBounds(bounds, options);
    };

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
            fitVisible(bounds, animate);
        },
        /** Goes back to the view from before `fit`. */
        restore() {
            if (before) {
                map.setView(before.center, before.zoom, { animate: false });
            }
            before = null;
        },
        destroy() {
            fits++;
            clearTimeout(timer);
            run++;
            stops.forEach((stop) => stop());
            map.off("dragstart", onDrag);
        },
    };
};
