import { atom, map } from "nanostores";

import type { Pattern } from "@/lib/questionStyle";
import type { Area } from "@/maps/engine";

/** An area drawn on top of the map, below the pins. */
export interface OverlayArea {
    type: "area";
    id: string;
    area: Area;
    fill: string;
    /** 0 for just a border. */
    fillOpacity: number;
    stroke: string;
    dashed?: boolean;
    /** A thick outline with a light edge: the true answer. */
    strong?: boolean;
    /** Drawn over the fill; always set in colourblind mode. */
    pattern?: Pattern;
    /** Shown inside the area where it fits, always as tooltip. */
    label?: string;
    /** Shown instead where the label doesn't fit. */
    short?: string;
    onTap?: () => void;
    /** A small popup with one button, opened by tapping the area. */
    popup?: { title: string; text: string; action: string; run: () => void };
}

/** A marker that must not look like a question pin. */
export interface OverlayPoint {
    type: "point";
    id: string;
    lat: number;
    lng: number;
    /** Station badge, the hider, a place of a question, or a seeker. */
    kind: "station" | "person" | "place" | "seeker";
    label: string;
    color?: string;
    /** Keeps the label visible. */
    permanent?: boolean;
    /** Where the label goes; right of the marker unless said. */
    side?: "top" | "bottom" | "left" | "right";
    /** Number of the question a place belongs to. */
    number?: number;
    /** Called with the new position; the marker is draggable if set. */
    onMove?: (lat: number, lng: number) => void;
    /** Draws a thin line from here, and keeps the label visible. */
    from?: { lat: number; lng: number };
}

export type Overlay = OverlayArea | OverlayPoint;

/**
 * What to draw besides pins and the remaining area, by feature. Each feature
 * only sets its own key and removes it with `setKey(key, undefined)`.
 */
export const mapOverlays = map<{
    answers?: Overlay[];
    references?: Overlay[];
    hider?: Overlay[];
    compare?: Overlay[];
    seekers?: Overlay[];
    reveals?: Overlay[];
    curses?: Overlay[];
}>({});

/**
 * While set, the next tap on the map calls this instead of its usual action,
 * and the map shows `hint` with a Cancel button.
 */
export const mapPick = map<{
    pick?: { hint: string; onPick: (lat: number, lng: number) => void };
}>({});

/** True while the user draws the game area, which shows the drawing tools. */
export const drawArea = atom<boolean>(false);
