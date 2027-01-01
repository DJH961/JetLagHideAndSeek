/** The colours of the search trail: now, half an hour and an hour ago. */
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

/** `age` from 0 for now to 1 for an hour ago. */
export const shadeOf = ([now, half, old]: string[], age: number) =>
    age < 0.5 ? mix(now, half, age * 2) : mix(half, old, age * 2 - 1);

/** So many shades, of two minutes each. */
const SHADES = 30;
const HOUR_S = 3600;

/** 0 for now up to `SHADES` for an hour ago and before; the middle if unknown. */
export const shadeNumber = (time: number | null, now: number) =>
    time === null
        ? Math.round(SHADES / 2)
        : Math.round(Math.min(1, Math.max(0, (now - time) / HOUR_S)) * SHADES);
export const ageOf = (shade: number) => shade / SHADES;
