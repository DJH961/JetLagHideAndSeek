/** Numbers on a regular grid, such as heights and the weather. Pure. */

export interface Grid {
    /** West, south, east, north. */
    box: [number, number, number, number];
    columns: number;
    rows: number;
    /** Row by row from the south west. */
    values: number[];
}

export const gridPoints = ({
    box: [west, south, east, north],
    columns,
    rows,
}: Pick<Grid, "box" | "columns" | "rows">) =>
    Array.from({ length: columns * rows }, (_, n) => ({
        lng: west + ((east - west) * (n % columns)) / (columns - 1),
        lat: south + ((north - south) * Math.floor(n / columns)) / (rows - 1),
    }));

/** Between the points of the grid; outside of it, as at its edge. */
export const valueAt = (
    { box: [west, south, east, north], columns, rows, values }: Grid,
    { lat, lng }: { lat: number; lng: number },
) => {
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
