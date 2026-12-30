/**
 * Which connected piece of land a place is on. Natural Earth, 1:10 million, as
 * in the package world-atlas: islands in lakes count to the land around them.
 */
import type { RequestOptions } from "./api/types";
import { gameBox, loadFile, type Spot } from "./gameBox";
import { inBackground } from "./heavy";
import { createMemo } from "./questions/memo";

const lands = createMemo<Awaited<ReturnType<typeof findLand>>>(10);

const findLand = async (pin: Spot, options: RequestOptions) => {
    const response = await loadFile(
        `${import.meta.env.BASE_URL.replace(/\/?$/, "/")}countries10.json`,
        options,
    );
    return inBackground(
        "landAt",
        [await response.text(), gameBox(pin), { lat: pin.lat, lng: pin.lng }],
        options.signal,
    );
};

const landOf = (pin: Spot, options: RequestOptions) =>
    lands([pin.lat, pin.lng, ...gameBox(pin)].join(), () =>
        findLand(pin, options),
    );

/** All of the game which is on the same land as the pin. */
export const landmassAround = async (pin: Spot, options: RequestOptions = {}) =>
    (await landOf(pin, options))?.region ?? false;

/** "Land of 214 km²". */
export const landmassName = async (pin: Spot, options: RequestOptions = {}) => {
    const km2 = (await landOf(pin, options))?.km2;
    return km2 === undefined
        ? null
        : `Land of ${km2 < 10 ? km2.toFixed(1) : Math.round(km2).toLocaleString("en")} km²`;
};
