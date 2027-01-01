/** Fits a photo into the square of a player, and makes it small. */
import { halvingSteps } from "@/lib/game/photos";

/**
 * Characters of the data URL. Every phone keeps the pictures of all, together
 * with the rest of the room.
 */
export const MAX_PICTURE = 12_000;
const SIDES = [160, 128, 96];
const QUALITIES = [0.85, 0.75, 0.65, 0.5, 0.35];
const MAX_ZOOM = 6;

interface Size {
    width: number;
    height: number;
}

/** The square of the photo which is seen, in its pixels. */
export interface Crop {
    x: number;
    y: number;
    side: number;
}

const clamp = (value: number, low: number, high: number) =>
    Math.min(high, Math.max(low, value));

const within = ({ width, height }: Size, { x, y, side }: Crop): Crop => ({
    x: clamp(x, 0, width - side),
    y: clamp(y, 0, height - side),
    side,
});

/** As much as fits; of an upright photo rather the top, where faces are. */
export const firstCrop = (size: Size): Crop => {
    const side = Math.min(size.width, size.height);
    return {
        x: (size.width - side) / 2,
        y: (size.height - side) / 3,
        side,
    };
};

/** Both as parts of the frame's side: the photo follows the finger. */
export const moveCrop = (
    size: Size,
    crop: Crop,
    { dx, dy }: { dx: number; dy: number },
) =>
    within(size, {
        ...crop,
        x: crop.x - dx * crop.side,
        y: crop.y - dy * crop.side,
    });

/** `at`, a point of the frame, stays where it is. */
export const zoomCrop = (
    size: Size,
    crop: Crop,
    factor: number,
    at = { x: 0.5, y: 0.5 },
) => {
    const most = Math.min(size.width, size.height);
    const side = clamp(crop.side / factor, most / MAX_ZOOM, most);
    return within(size, {
        x: crop.x + at.x * (crop.side - side),
        y: crop.y + at.y * (crop.side - side),
        side,
    });
};

/** Lowers the quality, then the size, until it is small enough. */
export const smallEnough = (
    encode: (side: number, quality: number) => string,
    limit = MAX_PICTURE,
) => {
    for (const side of SIDES) {
        for (const quality of QUALITIES) {
            const url = encode(side, quality);
            if (url.length <= limit) return url;
        }
    }
    throw new Error("This picture cannot be made small enough");
};

/** Drawn anew as JPEG, which every browser can write. */
const drawCrop = (image: HTMLImageElement, crop: Crop, side: number) => {
    let source: CanvasImageSource = image;
    let from = crop;
    const whole = { width: crop.side, height: crop.side };
    // One big step gives jagged edges
    for (const { width } of halvingSteps(whole, {
        width: side,
        height: side,
    })) {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = width;
        const context = canvas.getContext("2d")!;
        context.imageSmoothingQuality = "high";
        context.drawImage(
            source,
            from.x,
            from.y,
            from.side,
            from.side,
            0,
            0,
            width,
            width,
        );
        source = canvas;
        from = { x: 0, y: 0, side: width };
    }
    return source as HTMLCanvasElement;
};

export const cropPicture = (image: HTMLImageElement, crop: Crop) => {
    let drawn: { side: number; canvas: HTMLCanvasElement } | undefined;
    return smallEnough((side, quality) => {
        if (drawn?.side !== side) {
            drawn = { side, canvas: drawCrop(image, crop, side) };
        }
        return drawn.canvas.toDataURL("image/jpeg", quality);
    });
};
