/** A line's colour as a plain word, for who can't tell it by looking. */

/** Everyday words, each with a few typical shades of line colours. */
const PLAIN: Record<string, string[]> = {
    black: ["#000000", "#1b1b1b"],
    white: ["#ffffff"],
    grey: ["#808080", "#a6a6a6", "#5c5c5c"],
    red: ["#e2001a", "#ff0000", "#c8102e"],
    "dark red": ["#8b0000", "#7a1a2a"],
    orange: ["#f28c00", "#ec6608", "#ff8000"],
    brown: ["#8b5a2b", "#7a4b20", "#a0522d"],
    yellow: ["#ffdd00", "#ffff00", "#ffc800"],
    olive: ["#808000"],
    beige: ["#d8c7a0", "#b6a897"],
    "light green": ["#95c11f", "#8fd14f", "#a8e6a1"],
    green: ["#009640", "#00a000", "#4caf50"],
    "dark green": ["#005a2b", "#0b4d1e"],
    turquoise: ["#00a19a", "#1abc9c", "#40e0d0"],
    "light blue": ["#5bc5f2", "#009fe3", "#add8e6"],
    blue: ["#0069b4", "#1f4fd8", "#0000ff"],
    "dark blue": ["#00205b", "#002b7f", "#1d2d5c"],
    purple: ["#7b2d8e", "#800080", "#6a3d9a"],
    "light purple": ["#c3a6d8", "#9e76b3"],
    pink: ["#e5007d", "#ff69b4", "#f4a6c0"],
};

/** More words, only to tell apart two lines which share a plain one. */
const FINE: Record<string, string[]> = {
    ...PLAIN,
    charcoal: ["#36454f"],
    silver: ["#c0c0c0"],
    crimson: ["#b0003a"],
    coral: ["#ff6f61"],
    maroon: ["#800000"],
    amber: ["#ffb000"],
    gold: ["#d4af37"],
    lime: ["#bfd730", "#a4c400"],
    emerald: ["#00a870"],
    teal: ["#007c80"],
    "sky blue": ["#56b4e9"],
    "royal blue": ["#2a52be"],
    navy: ["#001f54"],
    violet: ["#8f5fd6"],
    magenta: ["#d6008f", "#ff00ff"],
};

type Lab = [number, number, number];

/** OKLab, where equal distances look about equally different. */
const lab = (hex: string): Lab => {
    const [r, g, b] = [1, 3, 5].map((i) => {
        const x = parseInt(hex.slice(i, i + 2), 16) / 255;
        return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
};

const apart = (a: Lab, b: Lab) => Math.hypot(...a.map((x, i) => x - b[i]));

const anchors = (words: Record<string, string[]>) =>
    Object.entries(words).flatMap(([word, list]) =>
        list.map((hex) => ({ word, at: lab(hex) })),
    );
const PLAIN_AT = anchors(PLAIN);
const FINE_AT = anchors(FINE);

const nearest = (colour: Lab, list: typeof PLAIN_AT) =>
    list.reduce((best, x) =>
        apart(colour, x.at) < apart(colour, best.at) ? x : best,
    ).word;

/** Closer than this, two colours are the same to the eye. */
const SAME = 0.04;

/**
 * `among` are the colours shown beside it, as of the lines of one station:
 * where another of them would get the same word, a finer one is used.
 * Null where there is no colour to name.
 */
export const colourName = (
    hex: string | undefined,
    among: (string | undefined)[] = [],
): string | null => {
    if (!hex || !/^#[\da-f]{6}$/i.test(hex)) return null;
    const own = lab(hex);
    const plain = nearest(own, PLAIN_AT);
    const rivals = among
        .filter((x): x is string => !!x && /^#[\da-f]{6}$/i.test(x))
        .map(lab)
        .filter((x) => apart(x, own) > SAME && nearest(x, PLAIN_AT) === plain);
    if (!rivals.length) return plain;
    const fine = nearest(own, FINE_AT);
    const twins = rivals.filter((x) => nearest(x, FINE_AT) === fine);
    if (!twins.length) return fine;
    const lighter = twins.every((x) => own[0] > x[0]);
    const darker = twins.every((x) => own[0] < x[0]);
    return lighter ? `lighter ${fine}` : darker ? `darker ${fine}` : fine;
};
