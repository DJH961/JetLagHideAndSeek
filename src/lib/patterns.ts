import type { Pattern } from "@/lib/questionStyle";

/**
 * Seamless tiles which tell colours apart without colour. `body` is SVG markup
 * for one `size` x `size` tile, shared by cards, pins and the map.
 */
export const PATTERN_SVG: Record<
    Pattern,
    (ink: string) => { size: number; body: string }
> = {
    solid: () => ({ size: 8, body: "" }),
    diagonal: (ink) => ({
        size: 8,
        body: `<path d="M-2 2L2 -2M0 8L8 0M6 10L10 6" stroke="${ink}" stroke-width="2" fill="none"/>`,
    }),
    dots: (ink) => ({
        size: 8,
        body: `<circle cx="4" cy="4" r="1.6" fill="${ink}"/>`,
    }),
    horizontal: (ink) => ({
        size: 6,
        body: `<path d="M0 3H6" stroke="${ink}" stroke-width="2" fill="none"/>`,
    }),
    vertical: (ink) => ({
        size: 6,
        body: `<path d="M3 0V6" stroke="${ink}" stroke-width="2" fill="none"/>`,
    }),
    grid: (ink) => ({
        size: 8,
        body: `<path d="M0 4H8M4 0V8" stroke="${ink}" stroke-width="1.5" fill="none"/>`,
    }),
    zigzag: (ink) => ({
        size: 10,
        body: `<path d="M0 7L5 3L10 7" stroke="${ink}" stroke-width="1.8" fill="none"/>`,
    }),
    checks: (ink) => ({
        size: 8,
        body: `<path d="M0 0H4V4H0ZM4 4H8V8H4Z" fill="${ink}"/>`,
    }),
};
