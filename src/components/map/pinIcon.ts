import * as L from "leaflet";

import { SUBJECTS } from "@/components/icons/drawings";
import { solidMarkup } from "@/components/icons/solid";
import type { Kind } from "@/lib/kinds";
import { PATTERN_SVG } from "@/lib/patterns";
import type { Pattern } from "@/lib/questionStyle";

export const DARK_INK = "#14202B";

/** The badge: a tile with the icon of the kind, as on the cards. */
const badge = (kind: Kind, fill: string, icon: string) =>
    `<rect x="29.5" y="-2.5" width="17" height="17" rx="3.5" fill="${fill}" stroke="${DARK_INK}" stroke-width="3"/><rect x="29.5" y="-2.5" width="17" height="17" rx="3.5" fill="${fill}" stroke="#fff" stroke-width="1.2"/><svg x="31" y="-1" width="14" height="14" viewBox="0 0 100 100" color="${icon}">${solidMarkup(SUBJECTS[kind === "radius" ? "radar" : kind], `jl-badge-${++count}`)}</svg>`;

const TEARDROP =
    "M22 50.5C22 50.5 5 32 5 19a17 17 0 1 1 34 0c0 13-17 31.5-17 31.5Z";

let count = 0;

export const pinIcon = ({
    fill,
    ink,
    icon,
    pattern,
    label,
    type,
    locked,
    focused,
}: {
    fill: string;
    ink: string;
    /** The colour of the icon on the badge. */
    icon: string;
    pattern: Pattern;
    label: string;
    type: Kind;
    locked: boolean;
    focused: boolean;
}) => {
    let overlay = "";
    if (pattern !== "solid") {
        const id = `jl-pin-${++count}`;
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
${badge(type, fill, icon)}${lock}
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
