import type { StationPlace } from "@/maps/api";

/**
 * All stations in the game area for the current station settings (types,
 * custom stations, merged duplicates), without hiding zones around them.
 */
export const loadStations = async (
    _signal?: AbortSignal,
): Promise<StationPlace[]> => {
    throw new Error("Not implemented");
};
