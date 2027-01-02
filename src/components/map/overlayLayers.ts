import * as L from "leaflet";

import { isDark, panel, panelSize } from "@/lib/appearance";
import { questions } from "@/lib/context";
import {
    mapOverlays,
    mapPick,
    type Overlay,
    type OverlayArea,
    type OverlayPoint,
} from "@/lib/mapOverlays";
import { onSatellite } from "@/lib/mapStyle";
import { PATTERN_SVG } from "@/lib/patterns";
import { looks } from "@/lib/portraits";
import type { Pattern } from "@/lib/questionStyle";
import { roomName } from "@/lib/share/incoming";

import { fadeIn, fadeOut } from "./fade";
import { GLYPHS } from "./glyphs";
import { findLabelSpot, labelWidth, screenRings } from "./labels";
import { pinScale } from "./pinScale";
import {
    escapeHtml,
    leanOf,
    type PinMarkup,
    type PinState,
    type PlacedPin,
    playerMarkup,
} from "./playerPin";
import { splitLayers } from "./splitLayers";
import { coveredHeight, TOP_INSET } from "./view";

const SVG = "http://www.w3.org/2000/svg";

const areaIds = new WeakMap<object, number>();
let nextAreaId = 0;

const signatureOf = (overlay: Overlay) => {
    // Players move and age all the time and are updated in place
    if (overlay.type === "point" && overlay.player) {
        return JSON.stringify(["player", !!overlay.onMove, overlay.permanent]);
    }
    if (overlay.type === "point") {
        const { kind, label, color, number, from, onMove, permanent } = overlay;
        return JSON.stringify([
            kind,
            label,
            color,
            number,
            from,
            !!onMove,
            permanent,
        ]);
    }
    if (overlay.type === "split")
        return JSON.stringify([overlay, isDark.get(), onSatellite.get()]);
    if (!areaIds.has(overlay.area)) areaIds.set(overlay.area, ++nextAreaId);
    const { fill, fillOpacity, stroke, dashed, strong, pattern, label, short } =
        overlay;
    return JSON.stringify([
        areaIds.get(overlay.area),
        fill,
        fillOpacity,
        stroke,
        dashed,
        strong,
        pattern,
        label,
        overlay.quiet,
        short,
        !!(overlay.onTap || overlay.popup),
    ]);
};

let pinCount = 0;

const playerIcon = ({ width, height, className, svg }: PinMarkup) => {
    pinCount++;
    return L.divIcon({
        className,
        iconSize: [width, height],
        // The point of the pin
        iconAnchor: [width / 2, height - 1],
        html: svg.replace(/(id="|url\(#)ID/g, `$1jl-player-${pinCount}-`),
    });
};

const pointIcon = (point: OverlayPoint) => {
    const { kind, color, number } = point;
    const fill = color ?? "#14202B";
    const content =
        kind === "place"
            ? `<span style="border-color:${fill}">${number ?? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 4 20 12 12 20 4 12Z"/></svg>'}</span>`
            : `<span style="border-color:${fill}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">${GLYPHS[kind as keyof typeof GLYPHS]}</svg></span>`;
    return L.divIcon({
        className: `jl-point jl-point-${kind}`,
        iconSize: [44, 44],
        iconAnchor: [22, 22],
        html: content,
    });
};

const popupContent = (
    popup: NonNullable<OverlayArea["popup"]>,
    close: () => void,
) => {
    const node = document.createElement("div");
    node.className = "jl-popup";
    const title = document.createElement("strong");
    title.textContent = popup.title;
    const text = document.createElement("span");
    text.textContent = popup.text;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = popup.action;
    button.onclick = () => {
        popup.run();
        close();
    };
    node.append(title, text, button);
    return node;
};

interface Drawn {
    overlay: Overlay;
    signature: string;
    layers: L.Layer[];
    popup?: L.Popup;
    label?: L.Marker;
    /** Of a player. */
    pin?: PinState & { markup?: PinMarkup; text?: string };
}

/**
 * Draws `mapOverlays` on the map and keeps it current. A small map in a sheet
 * hands in its own, and nothing lies over it.
 */
export const attachOverlays = (
    map: L.Map,
    source: typeof mapOverlays = mapOverlays,
) => {
    const small = source !== mapOverlays;
    if (!map.getPane("jl-areas")) {
        map.createPane("jl-areas").style.zIndex = "420";
        map.createPane("jl-points").style.zIndex = "590";
        map.createPane("jl-tags").style.zIndex = "425";
    }
    // Past the screen, for zooming out
    const container = map.getContainer();
    const renderer = L.svg({ pane: "jl-areas", padding: 0.5 });

    const defsRoot = document.createElementNS(SVG, "svg");
    defsRoot.setAttribute("width", "0");
    defsRoot.setAttribute("height", "0");
    defsRoot.style.position = "absolute";
    map.getContainer().appendChild(defsRoot);
    const patterns = new Set<string>();
    const patternUrl = (pattern: Pattern, ink: string) => {
        const id = `jl-area-${pattern}-${ink.replace(/\W/g, "")}`;
        if (!patterns.has(id)) {
            const { size, body } = PATTERN_SVG[pattern](ink);
            const element = document.createElementNS(SVG, "pattern");
            element.setAttribute("id", id);
            element.setAttribute("width", String(size));
            element.setAttribute("height", String(size));
            element.setAttribute("patternUnits", "userSpaceOnUse");
            // Widely spaced thin lines, so that street names stay readable
            const scale = pattern === "checks" ? 1.5 : 2.5;
            element.setAttribute("patternTransform", `scale(${scale})`);
            element.innerHTML = body
                .replace(
                    /stroke-width="([\d.]+)"/g,
                    (_, width) => `stroke-width="${width * 0.3}"`,
                )
                .replace(/ r="([\d.]+)"/g, (_, r) => ` r="${r * 0.5}"`);
            defsRoot.appendChild(element);
            patterns.add(id);
        }
        return `url(#${id})`;
    };

    const drawn = new Map<string, Drawn>();

    const createArea = (record: Drawn, overlay: OverlayArea) => {
        const interactive = !!(overlay.onTap || overlay.popup || overlay.label);
        if (
            overlay.strong ||
            (onSatellite.get() && overlay.stroke !== "none")
        ) {
            // Seen on light and dark tiles alike
            record.layers.push(
                L.geoJSON(overlay.area, {
                    style: {
                        renderer,
                        color: "#fff",
                        weight: overlay.strong ? 8 : 4,
                        fill: false,
                        interactive: false,
                    } as L.PathOptions,
                }),
            );
        }
        const base = L.geoJSON(overlay.area, {
            style: {
                renderer,
                color: overlay.stroke,
                weight: overlay.strong ? 4.5 : overlay.dashed ? 1.5 : 2,
                dashArray: overlay.dashed ? "5 6" : undefined,
                fill: overlay.fillOpacity > 0,
                fillColor: overlay.fill,
                fillOpacity: overlay.fillOpacity,
                interactive,
            } as L.PathOptions,
        });
        record.layers.push(base);
        if (overlay.pattern && overlay.pattern !== "solid") {
            record.layers.push(
                L.geoJSON(overlay.area, {
                    style: {
                        renderer,
                        stroke: false,
                        fillColor: patternUrl(
                            overlay.pattern,
                            overlay.stroke === "none"
                                ? overlay.fill
                                : overlay.stroke,
                        ),
                        // Over a full tint in the same colour it would vanish
                        fillOpacity: overlay.strong ? 0.85 : 0.4,
                        interactive: false,
                    } as L.PathOptions,
                }),
            );
        }
        if (overlay.label) {
            base.bindTooltip(escapeHtml(overlay.label), { sticky: true });
        }
        base.on("click", (e: L.LeafletMouseEvent) => {
            const current = record.overlay as OverlayArea;
            current.onTap?.();
            if (!current.popup) return;
            record.popup = L.popup({ closeButton: true, minWidth: 160 })
                .setLatLng(e.latlng)
                .setContent(
                    popupContent((record.overlay as OverlayArea).popup!, () =>
                        map.closePopup(),
                    ),
                )
                .openOn(map);
        });
    };

    /** Changes the marker itself, as a new one would flicker. */
    const updatePlayer = (record: Drawn) => {
        const marker = record.layers.at(-1) as L.Marker;
        const point = record.overlay as OverlayPoint;
        const pin = record.pin!;
        const markup = playerMarkup(point, pin);
        const classes = pin.markup?.className.split(" ");
        const element = marker.getElement();
        if (markup.svg !== pin.markup?.svg || !element) {
            marker.setIcon(playerIcon(markup));
        } else if (classes && markup.className !== pin.markup.className) {
            // It turns; a new drawing would jump
            element.classList.remove(...classes);
            element.classList.add(...markup.className.split(" "));
        }
        pin.markup = markup;
        const shown = !!(pin.big || point.permanent);
        // Below the point; where the pin lies there, above
        const top = pin.lean ? -56 : 0;
        const text = `${point.label}/${shown}/${top}`;
        if (text === pin.text) return;
        pin.text = text;
        marker.options.title = marker.options.alt = point.label;
        marker.getElement()?.setAttribute("title", point.label);
        marker.unbindTooltip();
        const [head, ...rest] = escapeHtml(point.label).split("\n");
        const content = rest.length
            ? `<strong>${head}</strong>${rest.map((line) => `<br>${line}`).join("")}`
            : head;
        marker.bindTooltip(content, {
            className: `jl-names${rest.length ? " jl-names-more" : ""}`,
            opacity: 0.95,
            permanent: shown,
            direction: top ? "top" : "bottom",
            offset: [0, top || 2],
        });
    };

    /** The player under a finger: nothing else moves or redraws it. */
    let held: Drawn | undefined;
    let big: Drawn | undefined;
    const enlarge = (record?: Drawn) => {
        const before = big;
        big = record;
        for (const one of [before, record]) {
            if (!one?.pin) continue;
            one.pin.big = one === big;
            (one.layers.at(-1) as L.Marker).setZIndexOffset(
                one.pin.big ? 2000 : 500,
            );
            updatePlayer(one);
        }
    };
    const shrink = () => enlarge();

    const createPlayer = (record: Drawn, point: OverlayPoint) => {
        record.pin = {};
        const marker = L.marker([point.lat, point.lng], {
            icon: playerIcon(playerMarkup(point)),
            pane: "jl-points",
            draggable: !!point.onMove,
            title: point.label,
            alt: point.label,
            zIndexOffset: 500,
        });
        marker.on("click", () => enlarge(big === record ? undefined : record));
        marker.on("dragstart", () => {
            // Upright, so that its point shows where it will be
            record.pin!.lean = undefined;
            updatePlayer(record);
            held = record;
        });
        marker.on("dragend", () => {
            held = undefined;
            const { lat, lng } = marker.getLatLng().wrap();
            (record.overlay as OverlayPoint).onMove?.(lat, lng);
            relabel();
        });
        record.layers.push(marker);
        updatePlayer(record);
    };

    /**
     * Who is right at a question pin, which lies above, or at the other team
     * leans out to a free side.
     */
    const leanPlayers = () => {
        // Nobody turns while a pin is dragged past them
        if (held || container.querySelector(".jl-pin .leaflet-drag-target"))
            return;
        const scale = pinScale(map.getZoom());
        const origin = map.getContainer().getBoundingClientRect();
        const placed: PlacedPin[] = [
            ...map.getContainer().querySelectorAll(".jl-pin"),
        ].map((element) => {
            const box = element.getBoundingClientRect();
            return {
                x: (box.left + box.right) / 2 - origin.left,
                y: box.bottom - origin.top,
            };
        });
        const playerOf = (record: Drawn) =>
            (record.overlay as OverlayPoint).player!;
        const players = [...drawn.values()]
            .filter((record) => record.pin)
            .sort((a, b) => +!!playerOf(b).hider - +!!playerOf(a).hider);
        for (const record of players) {
            const { x, y } = map.latLngToContainerPoint(
                (record.layers.at(-1) as L.Marker).getLatLng(),
            );
            const { you } = playerOf(record);
            const before = record.pin!.lean;
            const lean = leanOf({ x, y, you, lean: before }, placed, scale);
            record.pin!.lean = lean;
            placed.push({ x, y, lean, you });
            updatePlayer(record);
        }
    };

    const createPoint = (record: Drawn, point: OverlayPoint) => {
        if (point.player) return createPlayer(record, point);
        const position: [number, number] = [point.lat, point.lng];
        if (point.from) {
            const line: [number, number][] = [
                [point.from.lat, point.from.lng],
                position,
            ];
            for (const style of [
                { color: "#fff", weight: 4 },
                { color: point.color ?? "#14202B", weight: 1.5 },
            ]) {
                record.layers.push(
                    L.polyline(line, {
                        ...style,
                        renderer,
                        interactive: false,
                    }),
                );
            }
        }
        const marker = L.marker(position, {
            icon: pointIcon(point),
            pane: "jl-points",
            draggable: !!point.onMove,
            title: point.label,
            alt: point.label,
        });
        marker.bindTooltip(escapeHtml(point.label), {
            // The place of a question: a quiet name below all pins
            ...(point.kind === "place" && {
                pane: "jl-tags",
                className: "jl-tag",
            }),
            opacity: 0.9,
            permanent: !!point.permanent || !!point.from,
            direction: point.side ?? "right",
            offset: {
                right: [14, 0],
                left: [-14, 0],
                top: [0, -14],
                bottom: [0, 14],
            }[point.side ?? "right"] as [number, number],
        });
        marker.on("dragend", () => {
            const { lat, lng } = marker.getLatLng().wrap();
            (record.overlay as OverlayPoint).onMove?.(lat, lng);
        });
        record.layers.push(marker);
    };

    const remove = (record: Drawn, softly = false) => {
        if (big === record) big = undefined;
        if (held === record) held = undefined;
        if (record.popup && map.hasLayer(record.popup)) map.closePopup();
        const take = softly ? fadeOut : (layer: L.Layer) => layer.remove();
        if (record.label) take(record.label);
        record.layers.forEach(take);
    };

    /** Pins, markers and controls which labels must not cover. */
    const obstacles = () => {
        const origin = map.getContainer().getBoundingClientRect();
        const elements = map
            .getContainer()
            .querySelectorAll(
                ".jl-pin svg, .jl-player > svg, .jl-point span, .leaflet-control, .jl-bar",
            );
        return [...elements].map((element) => {
            const box = element.getBoundingClientRect();
            return L.bounds(
                [box.left - origin.left, box.top - origin.top],
                [box.right - origin.left, box.bottom - origin.top],
            );
        });
    };

    /** Names inside areas, at the visible spot with the most room. */
    const placeLabels = () => {
        leanPlayers();
        const size = map.getSize();
        const view = L.bounds(
            [4, small ? 4 : TOP_INSET],
            [size.x - 4, size.y - (small ? 0 : coveredHeight(map)) - 4],
        );
        const taken = obstacles();
        const areas = [...drawn.values()].flatMap((record) => {
            const { overlay } = record;
            return overlay.type === "area" && overlay.label && !overlay.quiet
                ? [{ record, overlay, rings: screenRings(map, overlay.area) }]
                : [];
        });
        // Small areas first, as they have the fewest places to go
        const extent = (rings: L.Point[][]) => {
            const box = L.bounds(rings.flat()).getSize();
            return box.x * box.y;
        };
        areas.sort((a, b) => extent(a.rings) - extent(b.rings));

        const kept = new Set<Drawn>();
        for (const { record, overlay, rings } of areas) {
            for (const text of [overlay.label!, overlay.short]) {
                if (!text) continue;
                const width = labelWidth(text);
                const spot = findLabelSpot(rings, width, view, taken);
                if (!spot) continue;
                taken.push(
                    L.bounds(
                        spot.subtract([width / 2, 11]),
                        spot.add([width / 2, 11]),
                    ),
                );
                const previous = record.label;
                const at = map.containerPointToLatLng(spot);
                record.label = L.marker(at, {
                    pane: "jl-points",
                    interactive: false,
                    keyboard: false,
                    zIndexOffset: -1000,
                    icon: L.divIcon({
                        className: "jl-label",
                        iconSize: [width, 22],
                        html: `<span>${escapeHtml(text)}</span>`,
                    }),
                }).addTo(map);
                kept.add(record);
                if (!previous) fadeIn(record.label);
                else if (previous.getLatLng().distanceTo(at) < 1) {
                    previous.remove();
                } else {
                    fadeIn(record.label);
                    fadeOut(previous);
                }
                break;
            }
        }
        // No room for the name any more
        for (const record of drawn.values()) {
            if (kept.has(record) || !record.label) continue;
            fadeOut(record.label);
            record.label = undefined;
        }
    };

    const draw = () => {
        const wanted = new Map<string, Overlay>();
        const all = source.get();
        for (const [feature, overlays] of Object.entries(all)) {
            // Possible answers would cover the areas being compared
            if (
                (feature === "answers" || feature === "whatif") &&
                all.compare?.length
            ) {
                continue;
            }
            for (const overlay of overlays ?? []) {
                wanted.set(`${feature}/${overlay.id}`, overlay);
            }
        }
        for (const [id, record] of drawn) {
            if (!wanted.has(id)) {
                remove(record, record.overlay.type === "area");
                drawn.delete(id);
            }
        }
        for (const [id, overlay] of wanted) {
            const signature = signatureOf(overlay);
            const old = drawn.get(id);
            if (old?.signature === signature) {
                old.overlay = overlay;
                if (overlay.type === "point" && old !== held) {
                    (old.layers[old.layers.length - 1] as L.Marker).setLatLng([
                        overlay.lat,
                        overlay.lng,
                    ]);
                    if (old.pin) updatePlayer(old);
                    if (overlay.from) {
                        for (const layer of old.layers.slice(0, -1)) {
                            (layer as L.Polyline).setLatLngs([
                                [overlay.from.lat, overlay.from.lng],
                                [overlay.lat, overlay.lng],
                            ]);
                        }
                    }
                }
                continue;
            }
            const record: Drawn = { overlay, signature, layers: [] };
            try {
                if (overlay.type === "area") createArea(record, overlay);
                else if (overlay.type === "split") {
                    record.layers.push(...splitLayers(map, renderer, overlay));
                } else createPoint(record, overlay);
                record.layers.forEach((layer) => layer.addTo(map));
                if (overlay.type === "area") record.layers.forEach(fadeIn);
            } catch (error) {
                console.log(error);
            }
            // Only now, so that the old one stays until the new one is there
            if (old) {
                // The name stays until its new place is known
                record.label = old.label;
                old.label = undefined;
                remove(old, overlay.type === "area");
            }
            drawn.set(id, record);
        }
        relabel();
    };

    /* While picking, the next tap does nothing but pick. */
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
        down = { x: e.clientX, y: e.clientY };
    };
    const onClick = (e: MouseEvent) => {
        const { pick } = mapPick.get();
        const target = e.target as Element;
        if (!pick || target.closest(".leaflet-control-container, .jl-bar")) {
            return;
        }
        e.stopPropagation();
        e.preventDefault();
        // The end of a drag is not a tap
        if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) {
            return;
        }
        const { lat, lng } = map.mouseEventToLatLng(e).wrap();
        mapPick.setKey("pick", undefined);
        pick.onPick(lat, lng);
    };
    container.addEventListener("pointerdown", onDown, true);
    container.addEventListener("click", onClick, true);

    const stopPick = mapPick.listen(({ pick }) => {
        container.classList.toggle("jl-picking", !!pick);
        if (pick) map.closePopup();
    });
    // Once the pins and controls have moved too
    let labelTimer: ReturnType<typeof setTimeout> | undefined;
    const relabel = () => {
        clearTimeout(labelTimer);
        labelTimer = setTimeout(placeLabels, 80);
    };
    const stops = [
        source.listen(draw),
        isDark.listen(draw),
        onSatellite.listen(draw),
        panel.listen(relabel),
        panelSize.listen(relabel),
        questions.listen(relabel),
        looks.listen(draw),
        roomName.listen(draw),
    ];
    map.on("moveend resize", relabel);
    map.on("click", shrink);
    draw();

    return () => {
        stops.forEach((stop) => stop());
        clearTimeout(labelTimer);
        stopPick();
        map.off("moveend resize", relabel);
        map.off("click", shrink);
        container.removeEventListener("pointerdown", onDown, true);
        container.removeEventListener("click", onClick, true);
        drawn.forEach((record) => remove(record));
        drawn.clear();
        renderer.remove();
        defsRoot.remove();
    };
};
