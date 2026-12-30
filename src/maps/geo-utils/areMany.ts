import type { Feature } from "geojson";

/** From here on `arcBuffer` takes seconds. */
const MANY = 300;

/** Too many for the exact way around the globe; `many.ts` is faster. */
export const areMany = (features: Feature<any>[]) => {
    let count = 0;
    for (const { geometry } of features) {
        count +=
            geometry.type === "MultiPoint" ? geometry.coordinates.length : 1;
    }
    return count > MANY;
};
