/**
 * A flat map in metres around a point (transverse Mercator on the WGS84
 * ellipsoid). Within 100 km of the centre distances are right to about 0.01 %.
 */
const A = 6378137;
const F = 1 / 298.257223563;
const N = F / (2 - F);
const N2 = N * N;
const N3 = N2 * N;
const RADIUS = (A / (1 + N)) * (1 + N2 / 4 + (N2 * N2) / 64);
const E = (2 * Math.sqrt(N)) / (1 + N);
/** Krüger's series. */
const ALPHA = [
    N / 2 - (2 * N2) / 3 + (5 * N3) / 16,
    (13 * N2) / 48 - (3 * N3) / 5,
    (61 * N3) / 240,
];
const BETA = [
    N / 2 - (2 * N2) / 3 + (37 * N3) / 96,
    N2 / 48 + N3 / 15,
    (17 * N3) / 480,
];
const DELTA = [
    2 * N - (2 * N2) / 3 - 2 * N3,
    (7 * N2) / 3 - (8 * N3) / 5,
    (56 * N3) / 15,
];
const RAD = Math.PI / 180;

export type Position = number[];

const forward = (lng: number, lat: number) => {
    const sin = Math.sin(lat * RAD);
    const t = Math.sinh(Math.atanh(sin) - E * Math.atanh(E * sin));
    const xi = Math.atan2(t, Math.cos(lng * RAD));
    const eta = Math.atanh(Math.sin(lng * RAD) / Math.sqrt(1 + t * t));
    let x = eta;
    let y = xi;
    for (let j = 0; j < 3; j++) {
        const k = 2 * (j + 1);
        x += ALPHA[j] * Math.cos(k * xi) * Math.sinh(k * eta);
        y += ALPHA[j] * Math.sin(k * xi) * Math.cosh(k * eta);
    }
    return [RADIUS * x, RADIUS * y];
};

export const planeAround = (lng0: number, lat0: number) => {
    const south = forward(0, lat0)[1];
    return {
        toPlane: ([lng, lat]: Position): Position => {
            const [x, y] = forward(lng - lng0, lat);
            return [x, y - south];
        },
        fromPlane: ([x, y]: Position): Position => {
            const eta = x / RADIUS;
            const xi = (y + south) / RADIUS;
            let e = eta;
            let c = xi;
            for (let j = 0; j < 3; j++) {
                const k = 2 * (j + 1);
                e -= BETA[j] * Math.cos(k * xi) * Math.sinh(k * eta);
                c -= BETA[j] * Math.sin(k * xi) * Math.cosh(k * eta);
            }
            const chi = Math.asin(Math.sin(c) / Math.cosh(e));
            let lat = chi;
            for (let j = 0; j < 3; j++) {
                lat += DELTA[j] * Math.sin(2 * (j + 1) * chi);
            }
            return [
                lng0 + Math.atan2(Math.sinh(e), Math.cos(c)) / RAD,
                lat / RAD,
            ];
        },
    };
};
