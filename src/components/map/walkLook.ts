/** The colours of the search trail: now, half an hour and an hour ago. */
export const WALK_LOOK = {
    dark: {
        core: ["#2f7fc4", "#7db4dd", "#c9dfef"],
        edge: ["#0b1d2c", "#0b1d2c", "#0b1d2c"],
        rim: "#0b1620",
        stripe: "#0b1d2c",
        stripeOpacity: 0.42,
    },
    light: {
        core: ["#17456f", "#4f8dbd", "#8fbbdb"],
        edge: ["#0c2740", "#2c638e", "#5b93bb"],
        rim: "#ffffff",
        stripe: "#ffffff",
        stripeOpacity: 0.62,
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

/** So many shades, of a few minutes each. */
const SHADES = 15;
const HOUR_S = 3600;

/** 0 for now up to `SHADES` for an hour ago and before; the middle if unknown. */
export const shadeNumber = (time: number | null, now: number) =>
    time === null
        ? Math.round(SHADES / 2)
        : Math.round(Math.min(1, Math.max(0, (now - time) / HOUR_S)) * SHADES);
export const ageOf = (shade: number) => shade / SHADES;
