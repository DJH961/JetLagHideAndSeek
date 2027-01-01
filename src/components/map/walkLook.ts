/** The colours of the search trail: now, half way back and at its start. */
export const WALK_LOOK = {
    dark: {
        core: ["#2f7fc4", "#7db4dd", "#c9dfef"],
        edge: ["#0b1d2c", "#0b1d2c", "#0b1d2c"],
        edgeWidth: 1.5,
        rim: "#0b1620",
        rimWidth: 1.8,
        rimOpacity: 0.55,
        lane: "#0b1d2c",
    },
    light: {
        core: ["#17456f", "#4f8dbd", "#82b3d8"],
        edge: ["#0c2740", "#2c638e", "#5b93bb"],
        edgeWidth: 1.4,
        rim: "#ffffff",
        rimWidth: 2.2,
        rimOpacity: 0.9,
        lane: "#ffffff",
    },
};

const mix = (a: string, b: string, share: number) =>
    `#${[1, 3, 5]
        .map((i) => {
            const from = parseInt(a.slice(i, i + 2), 16);
            const to = parseInt(b.slice(i, i + 2), 16);
            return Math.round(from + (to - from) * share)
                .toString(16)
                .padStart(2, "0");
        })
        .join("")}`;

/** `age` from 0 for now to 1 for the start of the search. */
export const shadeOf = ([now, half, old]: string[], age: number) =>
    age < 0.5 ? mix(now, half, age * 2) : mix(half, old, age * 2 - 1);

const SHADES = 30;
/** A search younger than this does not use all shades yet. */
const SHORTEST_S = 20 * 60;

/** Seconds from the first position until now: the colours go over all of it. */
export const spanOf = (first: number | null | undefined, now: number) =>
    Math.max(SHORTEST_S, first ? now - first : 0);

/** 0 for now up to `SHADES` for the start; the middle if the time is unknown. */
export const shadeNumber = (time: number | null, now: number, span: number) =>
    time === null
        ? Math.round(SHADES / 2)
        : Math.round(Math.min(1, Math.max(0, (now - time) / span)) * SHADES);
export const ageOf = (shade: number) => shade / SHADES;
