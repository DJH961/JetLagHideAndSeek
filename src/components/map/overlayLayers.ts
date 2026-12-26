import * as turf from "@turf/turf";
import * as L from "leaflet";

import {
    mapOverlays,
    mapPick,
    type Overlay,
    type OverlayArea,
    type OverlayPoint,
} from "@/lib/mapOverlays";
import { PATTERN_SVG } from "@/lib/patterns";
import type { Pattern } from "@/lib/questionStyle";

const SVG = "http://www.w3.org/2000/svg";

const escapeHtml = (text: string) =>
    text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const areaIds = new WeakMap<object, number>();
let nextAreaId = 0;

const signatureOf = (overlay: Overlay) => {
    if (overlay.type === "point") {
        const { kind, label, color, number, from, onMove } = overlay;
        return JSON.stringify([kind, label, color, number, from, !!onMove]);
    }
    if (!areaIds.has(overlay.area)) areaIds.set(overlay.area, ++nextAreaId);
    const { fill, fillOpacity, stroke, dashed, pattern, label } = overlay;
    return JSON.stringify([
        areaIds.get(overlay.area),
        fill,
        fillOpacity,
        stroke,
        dashed,
        pattern,
        label,
        !!(overlay.onTap || overlay.popup),
    ]);
};

const GLYPHS = {
    station:
        '<rect x="7" y="4" width="10" height="13" rx="2"/><path d="M7 11h10M9 20l2-3M15 20l-2-3"/>',
    person: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c1-5 4-7 7-7s6 2 7 7"/>',
};

const pointIcon = ({ kind, color, number }: OverlayPoint) => {
    const fill = color ?? "#14202B";
    const content =
        kind === "place"
            ? `<span style="border-color:${fill}">${number ?? ""}</span>`
            : `<span style="border-color:${fill}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">${GLYPHS[kind]}</svg></span>`;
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
}

/** Draws `mapOverlays` on the map and keeps it current. */
export const attachOverlays = (map: L.Map) => {
    if (!map.getPane("jl-areas")) {
        map.createPane("jl-areas").style.zIndex = "420";
        map.createPane("jl-points").style.zIndex = "590";
    }
    const renderer = L.svg({ pane: "jl-areas" });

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
            element.innerHTML = body;
            defsRoot.appendChild(element);
            patterns.add(id);
        }
        return `url(#${id})`;
    };

    const drawn = new Map<string, Drawn>();

    const createArea = (record: Drawn, overlay: OverlayArea) => {
        const interactive = !!(overlay.onTap || overlay.popup || overlay.label);
        const base = L.geoJSON(overlay.area, {
            style: {
                renderer,
                color: overlay.stroke,
                weight: overlay.dashed ? 1.5 : 2,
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
                        fillColor: patternUrl(overlay.pattern, overlay.stroke),
                        fillOpacity: 0.7,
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

    const createPoint = (record: Drawn, point: OverlayPoint) => {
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
            permanent: !!point.from,
            direction: "right",
            offset: [14, 0],
        });
        marker.on("dragend", () => {
            const { lat, lng } = marker.getLatLng().wrap();
            (record.overlay as OverlayPoint).onMove?.(lat, lng);
        });
        record.layers.push(marker);
    };

    const remove = (record: Drawn) => {
        if (record.popup && map.hasLayer(record.popup)) map.closePopup();
        record.label?.remove();
        record.layers.forEach((layer) => layer.remove());
    };

    /** Names inside areas, only where they fit and don't collide. */
    const placeLabels = () => {
        const taken: L.Bounds[] = [];
        const areas = [...drawn.values()].flatMap((record) => {
            const { overlay } = record;
            record.label?.remove();
            record.label = undefined;
            if (overlay.type !== "area" || !overlay.label) return [];
            const largest = turf
                .flatten(overlay.area)
                .features.map((part) => ({ part, size: turf.area(part) }))
                .sort((a, b) => b.size - a.size)[0];
            return largest ? [{ record, label: overlay.label, largest }] : [];
        });
        areas.sort((a, b) => b.largest.size - a.largest.size);

        for (const { record, label, largest } of areas) {
            const [w, s, e, n] = turf.bbox(largest.part);
            const low = map.latLngToLayerPoint([s, w]);
            const high = map.latLngToLayerPoint([n, e]);
            const width = label.length * 7.5 + 14;
            if (high.x - low.x < width || low.y - high.y < 28) continue;
            const [lng, lat] = turf.pointOnFeature(largest.part).geometry
                .coordinates;
            const center = map.latLngToLayerPoint([lat, lng]);
            const box = L.bounds(
                center.subtract([width / 2, 11]),
                center.add([width / 2, 11]),
            );
            if (taken.some((other) => other.intersects(box))) continue;
            taken.push(box);
            record.label = L.marker([lat, lng], {
                pane: "jl-points",
                interactive: false,
                keyboard: false,
                zIndexOffset: -1000,
                icon: L.divIcon({
                    className: "jl-label",
                    iconSize: [width, 22],
                    html: `<span>${escapeHtml(label)}</span>`,
                }),
            }).addTo(map);
        }
    };

    const draw = () => {
        const wanted = new Map<string, Overlay>();
        for (const [feature, overlays] of Object.entries(mapOverlays.get())) {
            for (const overlay of overlays ?? []) {
                wanted.set(`${feature}/${overlay.id}`, overlay);
            }
        }
        for (const [id, record] of drawn) {
            if (!wanted.has(id)) {
                remove(record);
                drawn.delete(id);
            }
        }
        for (const [id, overlay] of wanted) {
            const signature = signatureOf(overlay);
            const old = drawn.get(id);
            if (old?.signature === signature) {
                old.overlay = overlay;
                if (overlay.type === "point") {
                    (old.layers[old.layers.length - 1] as L.Marker).setLatLng([
                        overlay.lat,
                        overlay.lng,
                    ]);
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
                else createPoint(record, overlay);
                record.layers.forEach((layer) => layer.addTo(map));
            } catch (error) {
                console.log(error);
            }
            // Only now, so that the old one stays until the new one is there
            if (old) remove(old);
            drawn.set(id, record);
        }
        placeLabels();
    };

    /* While picking, the next tap does nothing but pick. */
    const container = map.getContainer();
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
    const stopOverlays = mapOverlays.listen(draw);
    map.on("zoomend", placeLabels);
    draw();

    return () => {
        stopOverlays();
        stopPick();
        map.off("zoomend", placeLabels);
        container.removeEventListener("pointerdown", onDown, true);
        container.removeEventListener("click", onClick, true);
        drawn.forEach(remove);
        drawn.clear();
        renderer.remove();
        defsRoot.remove();
    };
};
