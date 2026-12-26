import { describe, expect, it } from "vitest";

import { encodeQr, errorCorrection } from "@/lib/qr";

/* A separate reading of ISO/IEC 18004, to decode what `encodeQr` draws. */

const EXP: number[] = [];
const LOG: number[] = new Array(256).fill(0);
for (let i = 0, x = 1; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 256) x ^= 0x11d;
}

/** All zero for a valid Reed-Solomon block. */
const syndromes = (block: number[], count: number) =>
    Array.from({ length: count }, (_, i) =>
        block.reduce(
            (sum, byte) => (sum ? EXP[(LOG[sum] + i) % 255] : 0) ^ byte,
            0,
        ),
    );

/** Level M: [version, EC codewords per block, [blocks, data codewords]...] */
const TABLE: Record<number, [number, ...[number, number][]]> = {
    1: [10, [1, 16]],
    2: [16, [1, 28]],
    5: [24, [2, 43]],
    7: [18, [4, 31]],
    10: [26, [4, 43], [1, 44]],
    25: [28, [8, 47], [13, 48]],
    32: [28, [10, 46], [23, 47]],
    40: [28, [18, 47], [31, 48]],
};

const ALIGNMENT: Record<number, number[]> = {
    1: [],
    2: [6, 18],
    5: [6, 30],
    7: [6, 22, 38],
    10: [6, 28, 50],
    25: [6, 32, 58, 84, 110],
    32: [6, 34, 60, 86, 112, 138],
    40: [6, 30, 58, 86, 114, 142, 170],
};

function decode(grid: boolean[][]): string {
    const size = grid.length;
    const version = (size - 17) / 4;
    const at = (x: number, y: number) => Number(grid[y][x]);

    const positions = ALIGNMENT[version];
    const isFunction = (x: number, y: number) => {
        if (x === 6 || y === 6) return true;
        if (x < 9 && y < 9) return true;
        if (x >= size - 8 && y < 9) return true;
        if (x < 9 && y >= size - 8) return true;
        if (version >= 7) {
            if (x >= size - 11 && y < 6) return true;
            if (y >= size - 11 && x < 6) return true;
        }
        return positions.some((cx) =>
            positions.some(
                (cy) =>
                    Math.abs(x - cx) <= 2 &&
                    Math.abs(y - cy) <= 2 &&
                    !(cx === 6 && cy === 6) &&
                    !(cx === 6 && cy === positions.at(-1)) &&
                    !(cy === 6 && cx === positions.at(-1)),
            ),
        );
    };

    const spots: [number, number][] = [
        ...[0, 1, 2, 3, 4, 5, 7, 8].map((y): [number, number] => [8, y]),
        ...[7, 5, 4, 3, 2, 1, 0].map((x): [number, number] => [x, 8]),
    ];
    const format =
        spots.reduce((sum, [x, y], i) => sum | (at(x, y) << i), 0) ^ 0x5412;
    expect(format >>> 13).toBe(0); // level M
    const mask = (format >>> 10) & 7;
    const masked = (x: number, y: number) =>
        [
            (x + y) % 2,
            y % 2,
            x % 3,
            (x + y) % 3,
            (((y / 2) | 0) + ((x / 3) | 0)) % 2,
            ((x * y) % 2) + ((x * y) % 3),
            (((x * y) % 2) + ((x * y) % 3)) % 2,
            (((x + y) % 2) + ((x * y) % 3)) % 2,
        ][mask] === 0;

    const bits: number[] = [];
    let upward = true;
    for (let x = size - 1; x > 0; x -= 2) {
        if (x === 6) x--;
        for (let step = 0; step < size; step++) {
            const y = upward ? size - 1 - step : step;
            for (const column of [x, x - 1]) {
                if (isFunction(column, y)) continue;
                bits.push(at(column, y) ^ Number(masked(column, y)));
            }
        }
        upward = !upward;
    }
    const words: number[] = [];
    for (let i = 0; i + 8 <= bits.length; i += 8) {
        words.push(parseInt(bits.slice(i, i + 8).join(""), 2));
    }

    const [ecc, ...groups] = TABLE[version];
    const lengths = groups.flatMap(([count, length]) =>
        new Array<number>(count).fill(length),
    );
    const blocks: number[][] = lengths.map(() => []);
    let next = 0;
    for (let i = 0; i < Math.max(...lengths); i++) {
        lengths.forEach((length, b) => {
            if (i < length) blocks[b].push(words[next++]);
        });
    }
    const data = blocks.flat();
    for (let i = 0; i < ecc; i++) {
        for (const block of blocks) block.push(words[next++]);
    }
    expect(next).toBe(words.length);
    for (const block of blocks) {
        expect(syndromes(block, ecc).every((s) => s === 0)).toBe(true);
    }

    const stream = data.map((b) => b.toString(2).padStart(8, "0")).join("");
    expect(stream.slice(0, 4)).toBe("0100");
    const countBits = version <= 9 ? 8 : 16;
    const length = parseInt(stream.slice(4, 4 + countBits), 2);
    const bytes = Uint8Array.from({ length }, (_, i) =>
        parseInt(stream.slice(4 + countBits + i * 8).slice(0, 8), 2),
    );
    return new TextDecoder().decode(bytes);
}

describe("QR codes", () => {
    it("computes the published example's error correction", () => {
        // Version 1-M, "HELLO WORLD"
        const data = [
            32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236,
            17,
        ];
        expect(errorCorrection(data, 10)).toEqual([
            196, 35, 39, 119, 235, 215, 231, 226, 93, 23,
        ]);
    });

    it("draws the fixed patterns", () => {
        const grid = encodeQr("a")!;
        expect(grid).toHaveLength(21);
        const row = (y: number) => grid[y].slice(0, 8).map(Number).join("");
        expect(row(0)).toBe("11111110");
        expect(row(1)).toBe("10000010");
        expect(row(2)).toBe("10111010");
        expect(row(7)).toBe("00000000");
        expect(grid[13][8]).toBe(true);
    });

    it("writes the version information", () => {
        const grid = encodeQr("x".repeat(110))!;
        expect(grid).toHaveLength(45);
        let bits = "";
        for (let i = 17; i >= 0; i--) {
            bits += Number(grid[Math.floor(i / 3)][45 - 11 + (i % 3)]);
        }
        expect(bits).toBe("000111110010010100");
    });

    it.each([
        [1, 14],
        [2, 26],
        [5, 84],
        [7, 122],
        [10, 213],
        [25, 997],
        [32, 1538],
        [40, 2331],
    ])("is read back at version %i with %i bytes", (version, capacity) => {
        const text = "https://x.test/#s=Ab-_".repeat(200).slice(0, capacity);
        const grid = encodeQr(text)!;
        expect(grid).toHaveLength(version * 4 + 17);
        expect(decode(grid)).toBe(text);
    });

    it("encodes UTF-8", () => {
        expect(decode(encodeQr("Zürich 📍")!)).toBe("Zürich 📍");
    });

    it("refuses text which is too long", () => {
        expect(encodeQr("a".repeat(2332))).toBeNull();
    });
});
