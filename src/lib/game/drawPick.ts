/** The chance part of a draw, and the order of the reel which shows it. */

/** How long the reel runs; the drawn question is asked when it stops. */
export const DRAW_MS = 2500;

export const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];

/** Spreads the values of a counter over all 32 bits, one to one. */
const mix = (value: number) => {
    let z = Math.imul(value ^ (value >>> 16), 0x21f0aaad);
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
    return (z ^ (z >>> 15)) >>> 0;
};

/**
 * The same index of `count` for the same seed, each with the same chance:
 * values which would favour the first ones are rejected.
 */
export const pickIndex = (seed: number, count: number) => {
    const limit = Math.floor(2 ** 32 / count) * count;
    for (let state = seed >>> 0; ; ) {
        state = (state + 0x9e3779b9) >>> 0;
        const value = mix(state);
        if (value < limit) return value % count;
    }
};

/**
 * Which option each row of the reel shows, in the order of the menu. Three rows
 * are visible: the reel stops with row `length - 2` in the middle, which is
 * always `winner`.
 */
export const reelRows = (count: number, winner: number, least = 18) => {
    const steps = Math.max(least, count);
    return Array.from(
        { length: steps + 2 },
        (_, i) => (((winner - steps + i) % count) + count) % count,
    );
};

/** Nothing spins for one entered by hand; two at once still meet in time. */
const TYPED_MS = 1500;
export const drawTime = (draw: { typed?: boolean }) =>
    draw.typed ? TYPED_MS : DRAW_MS;
