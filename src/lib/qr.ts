/**
 * QR codes (ISO/IEC 18004): byte mode, error correction level M, versions 1 to
 * 40.
 */

/** Level M, by version - 1. */
const ECC_PER_BLOCK = [
    10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26,
    26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
    28, 28,
];
const BLOCKS = [
    1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17,
    18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49,
];

/** Modules left for data and error correction, in codewords. */
const totalCodewords = (version: number) => {
    let modules = (16 * version + 128) * version + 64;
    if (version >= 2) {
        const align = Math.floor(version / 7) + 2;
        modules -= (25 * align - 10) * align - 55;
        if (version >= 7) modules -= 36;
    }
    return modules >> 3;
};

const dataCodewords = (version: number) =>
    totalCodewords(version) - ECC_PER_BLOCK[version - 1] * BLOCKS[version - 1];

const multiply = (x: number, y: number) => {
    let result = 0;
    for (let i = 7; i >= 0; i--) {
        result = (result << 1) ^ ((result >>> 7) * 0x11d);
        result ^= ((y >>> i) & 1) * x;
    }
    return result;
};

/** The Reed-Solomon error correction codewords of one block. */
export function errorCorrection(data: number[], length: number): number[] {
    const divisor = new Array<number>(length).fill(0);
    divisor[length - 1] = 1;
    let root = 1;
    for (let i = 0; i < length; i++) {
        for (let j = 0; j < length; j++) {
            divisor[j] = multiply(divisor[j], root) ^ (divisor[j + 1] ?? 0);
        }
        root = multiply(root, 2);
    }
    const remainder = new Array<number>(length).fill(0);
    for (const byte of data) {
        const factor = byte ^ remainder.shift()!;
        remainder.push(0);
        divisor.forEach((c, i) => (remainder[i] ^= multiply(c, factor)));
    }
    return remainder;
}

const chooseVersion = (bytes: number) => {
    for (let version = 1; version <= 40; version++) {
        const bits = 4 + (version <= 9 ? 8 : 16) + 8 * bytes;
        if (bits <= dataCodewords(version) * 8) return version;
    }
    return null;
};

/** Data and error correction, interleaved as they are placed. */
function codewords(bytes: Uint8Array, version: number): number[] {
    const bits: number[] = [];
    const push = (value: number, length: number) => {
        for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
    };
    const capacity = dataCodewords(version) * 8;
    push(0b0100, 4);
    push(bytes.length, version <= 9 ? 8 : 16);
    for (const byte of bytes) push(byte, 8);
    push(0, Math.min(4, capacity - bits.length));
    push(0, (8 - (bits.length % 8)) % 8);
    for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) {
        push(pad, 8);
    }
    const data: number[] = [];
    for (let i = 0; i < bits.length; i += 8) {
        data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
    }

    const count = BLOCKS[version - 1];
    const ecc = ECC_PER_BLOCK[version - 1];
    const total = totalCodewords(version);
    const long = total % count;
    const shortData = Math.floor(total / count) - ecc;
    const blocks: number[][] = [];
    let offset = 0;
    for (let i = 0; i < count; i++) {
        const length = shortData + (i >= count - long ? 1 : 0);
        blocks.push(data.slice(offset, (offset += length)));
    }
    const corrections = blocks.map((block) => errorCorrection(block, ecc));

    const result: number[] = [];
    for (let i = 0; i <= shortData; i++) {
        for (const block of blocks) {
            if (i < block.length) result.push(block[i]);
        }
    }
    for (let i = 0; i < ecc; i++) {
        for (const block of corrections) result.push(block[i]);
    }
    return result;
}

const alignmentPositions = (version: number) => {
    if (version === 1) return [];
    const count = Math.floor(version / 7) + 2;
    const step =
        version === 32
            ? 26
            : Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
    const positions = [6];
    for (let p = version * 4 + 10; positions.length < count; p -= step) {
        positions.splice(1, 0, p);
    }
    return positions;
};

const MASKS: ((x: number, y: number) => boolean)[] = [
    (x, y) => (x + y) % 2 === 0,
    (_, y) => y % 2 === 0,
    (x) => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
    (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** The four penalty rules used to pick the most readable mask. */
function penalty(grid: boolean[][]) {
    const size = grid.length;
    let score = 0;
    let dark = 0;
    const columns = grid.map((_, x) => grid.map((row) => row[x]));
    for (const line of [...grid, ...columns]) {
        let run = 0;
        for (let i = 0; i < size; i++) {
            run = i && line[i] === line[i - 1] ? run + 1 : 1;
            if (run === 5) score += 3;
            else if (run > 5) score++;
        }
        const text = `0000${line.map(Number).join("")}0000`;
        for (let i = 0; i + 11 <= text.length; i++) {
            const part = text.slice(i, i + 11);
            if (part === "10111010000" || part === "00001011101") score += 40;
        }
    }
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const color = grid[y][x];
            if (color) dark++;
            if (
                x &&
                y &&
                color === grid[y - 1][x] &&
                color === grid[y][x - 1] &&
                color === grid[y - 1][x - 1]
            ) {
                score += 3;
            }
        }
    }
    const total = size * size;
    return (
        score + 10 * (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1)
    );
}

/**
 * The modules of the code for `text`, `[row][column]`, true when dark, without
 * the quiet zone. Null when the text is too long for a QR code.
 */
export function encodeQr(text: string): boolean[][] | null {
    const bytes = new TextEncoder().encode(text);
    const version = chooseVersion(bytes.length);
    if (version === null) return null;

    const size = version * 4 + 17;
    const grid = Array.from({ length: size }, () =>
        new Array<boolean>(size).fill(false),
    );
    /** Modules which carry no data and are never masked. */
    const fixed = Array.from({ length: size }, () =>
        new Array<boolean>(size).fill(false),
    );
    const set = (x: number, y: number, dark: boolean) => {
        grid[y][x] = dark;
        fixed[y][x] = true;
    };

    // Timing
    for (let i = 0; i < size; i++) {
        set(6, i, i % 2 === 0);
        set(i, 6, i % 2 === 0);
    }
    // Finders with their separators
    for (const [cx, cy] of [
        [3, 3],
        [size - 4, 3],
        [3, size - 4],
    ]) {
        for (let dy = -4; dy <= 4; dy++) {
            for (let dx = -4; dx <= 4; dx++) {
                const x = cx + dx;
                const y = cy + dy;
                if (x < 0 || y < 0 || x >= size || y >= size) continue;
                const ring = Math.max(Math.abs(dx), Math.abs(dy));
                set(x, y, ring !== 2 && ring !== 4);
            }
        }
    }
    const align = alignmentPositions(version);
    const last = align.length - 1;
    align.forEach((cx, i) =>
        align.forEach((cy, j) => {
            // Not on top of the finders
            if (
                (i === 0 && j === 0) ||
                (i === 0 && j === last) ||
                (i === last && j === 0)
            ) {
                return;
            }
            for (let dy = -2; dy <= 2; dy++) {
                for (let dx = -2; dx <= 2; dx++) {
                    const ring = Math.max(Math.abs(dx), Math.abs(dy));
                    set(cx + dx, cy + dy, ring !== 1);
                }
            }
        }),
    );
    if (version >= 7) {
        let rem = version;
        for (let i = 0; i < 12; i++) {
            rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
        }
        const bits = (version << 12) | rem;
        for (let i = 0; i < 18; i++) {
            const dark = ((bits >>> i) & 1) === 1;
            const a = size - 11 + (i % 3);
            const b = Math.floor(i / 3);
            set(a, b, dark);
            set(b, a, dark);
        }
    }

    const drawFormat = (mask: number) => {
        // The two bits of level M are 00.
        let rem = mask;
        for (let i = 0; i < 10; i++) {
            rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
        }
        const bits = ((mask << 10) | rem) ^ 0x5412;
        const bit = (i: number) => ((bits >>> i) & 1) === 1;
        for (let i = 0; i <= 5; i++) set(8, i, bit(i));
        set(8, 7, bit(6));
        set(8, 8, bit(7));
        set(7, 8, bit(8));
        for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
        for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
        for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
        set(8, size - 8, true);
    };
    drawFormat(0); // Reserves the space

    // Data, in two-module columns from the right, alternately up and down
    const words = codewords(bytes, version);
    let index = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        const upward = ((right + 1) & 2) === 0;
        for (let step = 0; step < size; step++) {
            const y = upward ? size - 1 - step : step;
            for (const x of [right, right - 1]) {
                if (fixed[y][x] || index >= words.length * 8) continue;
                grid[y][x] =
                    ((words[index >>> 3] >>> (7 - (index & 7))) & 1) === 1;
                index++;
            }
        }
    }

    const applyMask = (mask: number) => {
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                if (!fixed[y][x] && MASKS[mask](x, y)) {
                    grid[y][x] = !grid[y][x];
                }
            }
        }
    };
    let best = 0;
    let bestScore = Infinity;
    for (let mask = 0; mask < 8; mask++) {
        applyMask(mask);
        drawFormat(mask);
        const score = penalty(grid);
        if (score < bestScore) {
            best = mask;
            bestScore = score;
        }
        applyMask(mask);
    }
    applyMask(best);
    drawFormat(best);
    return grid;
}
