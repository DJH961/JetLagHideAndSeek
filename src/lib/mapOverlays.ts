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
    /** The label is only a tooltip. */
    quiet?: boolean;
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
    /** Station badge, the hider, a place of a question, a seeker, a time trap. */
    kind: "station" | "person" | "place" | "seeker" | "trap";
    label: string;
    /** Drawn as the pin of a player, or of several together. */
    player?: {
        /** Of those there; empty: me with `you`, else nobody in particular. */
        names: string[];
        you?: boolean;
        hider?: boolean;
        /** They are the whole side. */
        all?: boolean;
        /** Too old to say where they are now. */
        stale?: boolean;
    };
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

/**
 * The way of a thermometer and the line square to its middle, where warmer
 * turns into colder.
 */
export interface OverlaySplit {
    type: "split";
    id: string;
    from: { lat: number; lng: number };
    to: { lat: number; lng: number };
    /** How far the middle line goes to each side, in kilometres; 0: none. */
    reach: number;
    /** Draws the way too, with an arrow; else only its middle line. */
    way?: boolean;
    /** Written at the end of the way. */
    label?: string;
    /** Only an arrow: nothing is marked in the middle of the way. */
    plain?: boolean;
    /** For a preview beside something which matters more. */
    faint?: boolean;
}

export type Overlay = OverlayArea | OverlayPoint | OverlaySplit;

/**
 * What to draw besides pins and the remaining area, by feature. Each feature
 * only sets its own key and removes it with `setKey(key, undefined)`.
 */
export const mapOverlays = map<{
    answers?: Overlay[];
    /** Answers only assumed, see `whatIf.ts`. */
    whatif?: Overlay[];
    /** Admin zones a question is about, for hiders; see `divisions.ts`. */
    divisions?: Overlay[];
    references?: Overlay[];
    hider?: Overlay[];
    compare?: Overlay[];
    seekers?: Overlay[];
    /** Where I am, for a seeker who plays without GPS. */
    me?: Overlay[];
    reveals?: Overlay[];
    curses?: Overlay[];
    travel?: Overlay[];
    /** Where to take a random photo; known to this phone only. */
    photo?: Overlay[];
    traps?: Overlay[];
    /** Where frozen seekers must stay; known to this phone only. */
    freeze?: Overlay[];
    /** Where the seekers go on from, see `places.ts`. */
    places?: Overlay[];
    /** Where `tryQuestions.ts` assumes the seekers, only while it is open. */
    tryQuestions?: Overlay[];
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
