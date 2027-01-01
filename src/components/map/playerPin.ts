/** The pins of players: as big as question pins, with letters or a picture. */
import { SIGNS } from "@/components/icons/drawings";
import { solidMarkup } from "@/components/icons/solid";
import type { OverlayPoint } from "@/lib/mapOverlays";
import {
    initials,
    initialsOf,
    lookOf,
    looks,
    PICTURE,
    PLAYER_COLORS,
} from "@/lib/portraits";
import { roomName } from "@/lib/share/incoming";
import { TEAM_SIZE } from "@/lib/team";

const SHAPE =
    "M20 45C18 39 14.5 36.5 9.5 33.5A17 17 0 1 1 30.5 33.5C25.5 36.5 22 39 20 45Z";
const DARK = "#1b2838";
/** Behind the symbol of the seekers. */
const SLATE = "#34475b";
/** White letters cannot be read on the yellow itself. */
const DEEP_YELLOW = "#b86f00";
/** How much bigger after a tap. */
const BIG = 1.6;

export const escapeHtml = (text: string) =>
    text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

interface Face {
    ring: string;
    deep: string;
    text: string;
    picture?: string;
}

const colors = (id: string) => {
    const [ring, deep] = PLAYER_COLORS[id] ?? PLAYER_COLORS.blue;
    return { ring, deep: id === "yellow" ? DEEP_YELLOW : deep };
};

const facesOf = ({ player, color }: OverlayPoint): Face[] => {
    const { names, you, hider } = player!;
    const own = roomName.get();
    const list = names.length || !you || !own ? names : [own];
    if (!list.length) {
        const plain = colors(hider ? "red" : "blue");
        return [
            {
                ring: color ?? plain.ring,
                deep: color ?? plain.deep,
                text: you ? "You" : "?",
            },
        ];
    }
    const all = looks.get();
    return list.slice(0, 2).map((name) => {
        const { color: id, picture } = lookOf(all, name);
        return {
            ...colors(hider ? "red" : id),
            text:
                initials.get()[name] ??
                initialsOf([...Object.keys(all), name])[name] ??
                "?",
            ...(picture && PICTURE.test(picture) && { picture }),
        };
    });
};

/** Sizes by the number of letters, alone and in one half. */
const SIZES = [
    [19, 19, 14, 10.5],
    [13, 13, 9, 6.5],
];

const letters = (text: string, x: number, half: boolean) => {
    const size = SIZES[half ? 1 : 0][Math.min([...text].length, 3)];
    return `<text x="${x}" y="${20 + size * 0.36}" font-size="${size}">${escapeHtml(text)}</text>`;
};

const face = ({ deep, text, picture }: Face, x: number, width: number) =>
    `<rect x="${x}" y="6" width="${width}" height="28" fill="${deep}"/>${
        picture
            ? `<image href="${picture}" x="${x}" y="6.5" width="${width}" height="27" preserveAspectRatio="xMidYMid slice"/>`
            : letters(text, x + width / 2, width < 20)
    }`;

/** The ring, in as many equal parts as there are players. */
const ringOf = (rings: string[]) => {
    const at = (i: number) => {
        const angle = (i / rings.length) * 2 * Math.PI;
        const x = 20 + 40 * Math.sin(angle);
        return `${x.toFixed(2)} ${(20 - 40 * Math.cos(angle)).toFixed(2)}`;
    };
    return rings
        .map(
            (ring, i) =>
                `<path d="M20 20L${at(i)}A40 40 0 0 1 ${at(i + 1)}Z" fill="${ring}" stroke="${DARK}" stroke-width="1.2"/>`,
        )
        .join("");
};

/** The symbol of the side, and how many of it are there. */
const teamHeadOf = (hider: boolean, badge: string) => {
    const width = badge.length > 2 ? 24 : badge.length > 1 ? 19 : 16;
    return `<circle cx="20" cy="20" r="13.5" fill="${hider ? colors("red").deep : SLATE}"/><svg x="9.5" y="9.5" width="21" height="21" viewBox="0 0 100 100" color="#fff">${solidMarkup(SIGNS[hider ? "hider" : "seeker"], "ID-sign")}</svg><rect x="${34 - width / 2}" y="-3" width="${width}" height="16" rx="8" fill="#fff" stroke="${DARK}" stroke-width="1.6"/><text x="34" y="9" font-size="11" style="fill:${DARK}">${badge}</text>`;
};

export interface PinState {
    /** After a tap. */
    big?: boolean;
    /** To this side, where a question pin would cover it. */
    lean?: "left" | "right";
}

/** "ID" stands for the ids, which differ on every pin. */
export const playerMarkup = (
    point: OverlayPoint,
    { big, lean }: PinState = {},
) => {
    const { names, hider, all } = point.player!;
    const isTeam = names.length >= TEAM_SIZE;
    const [a, b] = facesOf(point);
    const edge = hider ? "#fff" : DARK;
    const scale = big ? BIG : 1;
    return {
        width: 40 * scale,
        height: 47 * scale,
        className: `jl-player${hider ? " jl-player-hider" : ""}${point.player!.stale ? " jl-stale" : ""}${big ? " jl-big" : ""}${lean ? ` jl-lean-${lean}` : ""}`,
        svg: `<svg width="${40 * scale}" height="${47 * scale}" viewBox="0 0 40 47" aria-hidden="true"><defs><clipPath id="ID"><circle cx="20" cy="20" r="13.5"/></clipPath><clipPath id="IDh"><path d="${SHAPE}"/></clipPath></defs><path d="${SHAPE}" fill="${edge}" stroke="${edge}" stroke-width="3.5" stroke-linejoin="round"/><g clip-path="url(#IDh)"><rect width="40" height="47" fill="${a.ring}"/>${
            isTeam && !hider
                ? ringOf(
                      names.map(
                          (name) =>
                              colors(lookOf(looks.get(), name).color).ring,
                      ),
                  )
                : b
                  ? `<rect x="20" width="20" height="47" fill="${b.ring}"/>`
                  : ""
        }</g><g class="jl-head">${
            isTeam
                ? teamHeadOf(!!hider, all ? "All" : `${names.length}`)
                : `<g clip-path="url(#ID)">${
                      b
                          ? `${face(a, 6.5, 13.5)}${face(b, 20, 13.5)}<path d="M20 6v28" stroke="${edge}" stroke-width="1"/>`
                          : face(a, 6.5, 27)
                  }</g>`
        }</g></svg>`,
    };
};

export type PinMarkup = ReturnType<typeof playerMarkup>;
