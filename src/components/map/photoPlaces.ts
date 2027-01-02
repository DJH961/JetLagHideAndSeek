/** Which aerial photos a view of the map needs, and how a zoom moves it. */

/** The finest photos asked for; where there are none, coarser ones show. */
const FINEST = 20;

/** What the map shows: the width of the world, and its corner, in pixels. */
export interface View {
    world: number;
    x: number;
    y: number;
}
export interface Size {
    x: number;
    y: number;
}
export interface Place {
    z: number;
    x: number;
    y: number;
}
/** As CSS does it, size and place each on a straight line. */
export const between = (from: View, to: View, t: number): View => ({
    world: from.world + (to.world - from.world) * t,
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
});

/** The zoom of the photos which are sharp in a view. */
export const sharpZoom = ({ world }: View, retina: boolean) =>
    Math.min(
        FINEST,
        Math.max(2, Math.round(Math.log2(world / 256)) + (retina ? 1 : 0)),
    );

/** The photos of a zoom which a view needs, from the middle outwards. */
export const placesIn = (view: View, size: Size, z: number, past = 0) => {
    const last = 2 ** z - 1;
    const tile = view.world / 2 ** z;
    const range = (from: number, length: number) => [
        Math.max(0, Math.floor((from - length * past) / tile)),
        Math.min(last, Math.ceil((from + length * (1 + past)) / tile) - 1),
    ];
    const [left, right] = range(view.x, size.x);
    const [top, bottom] = range(view.y, size.y);
    const found: Place[] = [];
    for (let x = left; x <= right; x++)
        for (let y = top; y <= bottom; y++) found.push({ z, x, y });
    const midX = (view.x + size.x / 2) / tile - 0.5;
    const midY = (view.y + size.y / 2) / tile - 0.5;
    const away = ({ x, y }: Place) => Math.hypot(x - midX, y - midY);
    return found.sort((a, b) => away(a) - away(b));
};
