export interface View {
    scale: number;
    /** Offset of the middle of the picture from the middle of the screen. */
    x: number;
    y: number;
}

export const START: View = { scale: 1, x: 0, y: 0 };
const MAX_SCALE = 6;

const within = (value: number, limit: number) =>
    Math.min(limit, Math.max(-limit, value)) || 0;

/** Zooms by `factor` around a point, keeping the picture on the screen. */
export const zoomAt = (
    view: View,
    factor: number,
    px: number,
    py: number,
    width: number,
    height: number,
): View => {
    const scale = Math.min(MAX_SCALE, Math.max(1, view.scale * factor));
    const applied = scale / view.scale;
    return {
        scale,
        x: within(px - (px - view.x) * applied, ((scale - 1) * width) / 2),
        y: within(py - (py - view.y) * applied, ((scale - 1) * height) / 2),
    };
};
