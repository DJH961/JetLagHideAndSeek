/**
 * Heights above the sea for the question about sea level. Everybody gets the
 * same grid, so that the answer and the map agree. Terrain Tiles of AWS Open
 * Data: https://registry.opendata.aws/terrain-tiles/.
 */
import type { RequestOptions } from "./api/types";
import { gameBox, loadFile, type Spot } from "./gameBox";
import { inBackground } from "./heavy";
import { gridPoints, type Heights } from "./heavy/lowLand";
import type { Box } from "./nearestShape";

const TILE = 256;
const HEIGHT_TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";
/** Points along the longer side; more would be slow on a phone. */
const HEIGHT_POINTS = 160;

const toWorld = (lng: number, lat: number): [number, number] => {
    const sin = Math.sin((lat * Math.PI) / 180);
    return [
        lng / 360 + 0.5,
        0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI),
    ];
};
export const decodeHeight = (r: number, g: number, b: number) =>
    r * 256 + g + b / 256 - 32768;

/** The colours of a tile as RGBA; replaced in tests, which have no canvas. */
export const pictures = {
    read: async (response: Response): Promise<Uint8ClampedArray> => {
        const picture = await createImageBitmap(await response.blob(), {
            // The colours are numbers: nothing may touch them
            colorSpaceConversion: "none",
            premultiplyAlpha: "none",
        });
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = TILE;
        const context = canvas.getContext("2d", { willReadFrequently: true })!;
        context.drawImage(picture, 0, 0);
        return context.getImageData(0, 0, TILE, TILE).data;
    },
};

const heightsFor = async (
    box: Box,
    options: RequestOptions,
): Promise<Heights> => {
    const [x0, y0] = toWorld(box[0], box[3]);
    const [x1, y1] = toWorld(box[2], box[1]);
    const size = Math.max(x1 - x0, y1 - y0);
    const zoom = Math.min(
        12,
        Math.max(0, Math.ceil(Math.log2(HEIGHT_POINTS / size / TILE))),
    );
    const across = 2 ** zoom;
    const tiles = new Map<string, Uint8ClampedArray>();
    const wanted: [number, number][] = [];
    const last = (v: number) => Math.min(across - 1, Math.floor(v * across));
    for (let y = last(y0); y <= last(y1); y++) {
        for (let x = last(x0); x <= last(x1); x++) wanted.push([x, y]);
    }
    await Promise.all(
        wanted.map(async ([x, y]) => {
            const response = await loadFile(
                `${HEIGHT_TILES}/${zoom}/${x}/${y}.png`,
                options,
            );
            tiles.set(`${x},${y}`, await pictures.read(response));
        }),
    );
    const pixel = (px: number, py: number) => {
        const max = across * TILE - 1;
        const x = Math.min(max, Math.max(0, px));
        const y = Math.min(max, Math.max(0, py));
        const tile = tiles.get(
            `${Math.floor(x / TILE)},${Math.floor(y / TILE)}`,
        );
        if (!tile) return null;
        const at = ((y % TILE) * TILE + (x % TILE)) * 4;
        return decodeHeight(tile[at], tile[at + 1], tile[at + 2]);
    };
    const { columns, rows } = heightGrid(box);
    const values = gridPoints({ box, columns, rows }).map(({ lng, lat }) => {
        const [x, y] = toWorld(lng, lat);
        // Between the four pixels around it
        const px = x * across * TILE - 0.5;
        const py = y * across * TILE - 0.5;
        const [ix, iy] = [Math.floor(px), Math.floor(py)];
        let [sum, weight] = [0, 0];
        for (const [dx, dy] of [
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1],
        ]) {
            const value = pixel(ix + dx, iy + dy);
            if (value === null) continue;
            const share =
                Math.abs(1 - dx - (px - ix)) * Math.abs(1 - dy - (py - iy));
            sum += value * share;
            weight += share;
        }
        return weight ? sum / weight : 0;
    });
    return { box, columns, rows, values };
};

const heightGrid = ([west, south, east, north]: Box) => {
    const wide =
        (east - west) * Math.cos((((south + north) / 2) * Math.PI) / 180);
    const high = north - south;
    const step = Math.max(wide, high) / HEIGHT_POINTS;
    return {
        columns: Math.max(2, Math.ceil(wide / step) + 1),
        rows: Math.max(2, Math.ceil(high / step) + 1),
    };
};

export const heightIn = (field: Heights, { lat, lng }: Spot) => {
    const [west, south, east, north] = field.box;
    const { columns, rows, values } = field;
    const place = (share: number, count: number) => {
        const x = Math.min(1, Math.max(0, share)) * (count - 1);
        const low = Math.min(count - 2, Math.floor(x));
        return [low, x - low];
    };
    const [i, x] = place((lng - west) / (east - west), columns);
    const [j, y] = place((lat - south) / (north - south), rows);
    const at = (column: number, row: number) => values[row * columns + column];
    return (
        (at(i, j) * (1 - x) + at(i + 1, j) * x) * (1 - y) +
        (at(i, j + 1) * (1 - x) + at(i + 1, j + 1) * x) * y
    );
};

let last: { key: string; heights: Heights } | null = null;
const heightsAround = async (pin: Spot, options: RequestOptions) => {
    const box = gameBox(pin);
    const key = box.join();
    if (last?.key === key) return last.heights;
    const heights = await heightsFor(box, options);
    last = { key, heights };
    return heights;
};

/** Metres above the sea, on the grid which belongs to the seekers' pin. */
export const heightAt = async (
    at: Spot,
    pin: Spot,
    options: RequestOptions = {},
) => heightIn(await heightsAround(pin, options), at);

/** Where it is at most as high above, or as deep below, as at the pin. */
export const closerToSea = async (pin: Spot, options: RequestOptions = {}) => {
    const heights = await heightsAround(pin, options);
    return inBackground(
        "lowLand",
        [heights, Math.abs(heightIn(heights, pin))],
        options.signal,
    );
};
