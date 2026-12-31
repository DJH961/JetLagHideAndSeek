import * as L from "leaflet";

import { PATTERN_SVG } from "@/lib/patterns";
import type { Pattern } from "@/lib/questionStyle";
import type { Question } from "@/maps/schema";

export const DARK_INK = "#14202B";

/** 10 by 10 drawings, told apart by shape alone. */
const TYPE_MARKS: Record<Question["id"], string> = {
    radius: '<circle cx="5" cy="5" r="4"/><circle cx="5" cy="5" r="1"/>',
    thermometer:
        '<path d="M4 6V2a1 1 0 0 1 2 0v4"/><circle cx="5" cy="7.5" r="1.8"/>',
    tentacles: '<path d="M5 5V1M5 5 1.5 8.5M5 5l3.5 3.5"/>',
    matching: '<circle cx="3.5" cy="5" r="3"/><circle cx="6.5" cy="5" r="3"/>',
    weather:
        '<path d="M3 7.5h4.2a1.9 1.9 0 0 0 .2-3.8 2.7 2.7 0 0 0-5.1.7A1.6 1.6 0 0 0 3 7.5Z"/>',
    measuring: '<path d="M1 8h8M2 8V4M5 8V5.5M8 8V4"/>',
};

const TEARDROP =
    "M22 50.5C22 50.5 5 32 5 19a17 17 0 1 1 34 0c0 13-17 31.5-17 31.5Z";

let patternCount = 0;

export const pinIcon = ({
    fill,
    ink,
    pattern,
    label,
    type,
    locked,
    focused,
}: {
    fill: string;
    ink: string;
    pattern: Pattern;
    label: string;
    type: Question["id"];
    locked: boolean;
    focused: boolean;
}) => {
    let overlay = "";
    if (pattern !== "solid") {
        const id = `jl-pin-${++patternCount}`;
        const { size, body } = PATTERN_SVG[pattern](ink);
        overlay = `<defs><pattern id="${id}" width="${size}" height="${size}" patternUnits="userSpaceOnUse">${body}</pattern></defs><path d="${TEARDROP}" fill="url(#${id})"/>`;
    }
    const lock = locked
        ? `<circle cx="8" cy="8" r="7.5" fill="#fff" stroke="${DARK_INK}"/><rect x="4.5" y="7.5" width="7" height="5" rx="1" fill="${DARK_INK}"/><path d="M6 7.5V6a2 2 0 0 1 4 0v1.5" fill="none" stroke="${DARK_INK}" stroke-width="1.5"/>`
        : "";
    const width = focused ? 56 : 44;
    const height = focused ? 66 : 52;

    return L.divIcon({
        className: "jl-pin",
        iconSize: [width, height],
        iconAnchor: [width / 2, height - 1],
        html: `<svg width="${width}" height="${height}" viewBox="0 0 44 52" aria-hidden="true">
<path d="${TEARDROP}" fill="none" stroke="${DARK_INK}" stroke-width="${focused ? 6 : 4}"/>
<path d="${TEARDROP}" fill="${fill}"/>${overlay}
<path d="${TEARDROP}" fill="none" stroke="#fff" stroke-width="2"/>
<circle cx="22" cy="19" r="12" fill="#fff"/>
<text x="22" y="19" text-anchor="middle" dominant-baseline="central" font-size="${label.length > 2 ? 10 : 13}" font-weight="600" fill="${DARK_INK}">${label}</text>
<circle cx="38" cy="5" r="7.5" fill="#fff" stroke="${DARK_INK}"/>
<g transform="translate(33 0)" fill="none" stroke="${DARK_INK}" stroke-width="1.2" stroke-linecap="round">${TYPE_MARKS[type]}</g>${lock}
</svg>`,
    });
};

/** A small neutral dot for the points of custom questions. */
export const dotIcon = () =>
    L.divIcon({
        className: "jl-dot",
        iconSize: [44, 44],
        iconAnchor: [22, 22],
        html: "<span></span>",
    });
