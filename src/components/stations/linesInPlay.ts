/** Which lines still matter, and where each of them goes. */
import type { StationCircle, StationPlace } from "@/maps/api";
import { extractStationLabel } from "@/maps/geo-utils";
import { type Line, linesAt } from "@/maps/lines";

/**
 * By line id, how many of the stations still possible it stops at. Null while
 * none are worked out, as then no line may be called out of play.
 */
export const stationsPerLine = (
    lines: Line[],
    circles: StationCircle[],
    leftOut: string[],
): Map<string, number> | null => {
    if (circles.length === 0) return null;
    const out = new Set(leftOut);
    const counts = new Map(lines.map((line) => [line.id, 0]));
    for (const { properties: place } of circles) {
        if (out.has(place.properties.id)) continue;
        for (const { id } of linesAt(lines, place)) {
            counts.set(id, counts.get(id)! + 1);
        }
    }
    return counts;
};

/**
 * "Wasserbillig to Kleinbettingen": the first and last station of the game on
 * the line's way. `order` holds the ids of its stops as it serves them.
 */
export const lineEnds = (order: string[], places: StationPlace[]) => {
    const names = new Map(
        places.flatMap((place) => {
            const name = String(extractStationLabel(place) ?? "");
            return (place.stops ?? [place]).map(
                (stop) => [stop.properties.id, name] as const,
            );
        }),
    );
    const along = order.flatMap((id) => names.get(id) || []);
    if (along.length === 0) return "";
    const [first, last] = [along[0], along[along.length - 1]];
    if (first !== last) return `${first} to ${last}`;
    // A round trip
    const other = along.find((name) => name !== first);
    return other ? `${first} to ${other} and back` : `Only ${first}`;
};
