/**
 * Ships which the players may add to a ready-made area, line by line. Whether
 * one is on is told by the station list alone, which both sides share and agree
 * on: a line which is on has its piers there. A pier beside a listed station
 * takes its name, so that the two are merged like any stops of one station.
 */
import { type AreaPack, piersOf, readyPackOf, type Ship } from "@/lib/areas";
import { customStations, polyGeoJSON, useCustomStations } from "@/lib/context";

type Pier = { id: string; name: string; lat: number; lng: number };

/** A line between listed stations only is always there and has no switch. */
export const hasSwitch = (pack: AreaPack, ship: Ship) =>
    piersOf(pack, ship).length > 0;

/** `stations` holds the ids of the game's own stations. */
export const isShipOn = (pack: AreaPack, ship: Ship, stations: string[]) => {
    if (!hasSwitch(pack, ship)) return true;
    const others = new Set(
        (pack.ships ?? [])
            .filter((x) => x.id !== ship.id)
            .flatMap((x) => x.stops.map((stop) => stop.id)),
    );
    const piers = piersOf(pack, ship).filter((x) => !x.off);
    const only = piers.filter((x) => !others.has(x.id));
    // A pier of its own is enough: single ones may be missing
    return only.length > 0
        ? only.some((x) => stations.includes(x.id))
        : piers.every((x) => stations.includes(x.id));
};

/**
 * What to do with the stations to switch a line. A pier which another line
 * needs stays, and one which is there already is not added again.
 */
export const shipChange = (
    pack: AreaPack,
    ship: Ship,
    on: boolean,
    stations: string[],
): {
    add: Pier[];
    /** Piers which start switched off: to add and leave out. */
    addOff: Pier[];
    remove: string[];
} => {
    const piers = piersOf(pack, ship);
    if (on) {
        const missing = piers.filter((x) => !stations.includes(x.id));
        const named = (some: typeof piers): Pier[] =>
            some.map(({ id, name, lat, lng, at }) => ({
                id,
                name:
                    pack.ready?.stations.find((x) => x.id === at)?.name ?? name,
                lat,
                lng,
            }));
        return {
            add: named(missing.filter((x) => !x.off)),
            addOff: named(missing.filter((x) => x.off)),
            remove: [],
        };
    }
    const needed = new Set(
        (pack.ships ?? [])
            .filter((x) => x.id !== ship.id && isShipOn(pack, x, stations))
            .flatMap((x) => x.stops.map((stop) => stop.id)),
    );
    return {
        add: [],
        addOff: [],
        remove: piers
            .map((x) => x.id)
            .filter((id) => stations.includes(id) && !needed.has(id)),
    };
};

/** Names of the lines of a pack which do not count, as their ship is off. */
export const shipLinesOff = (pack: AreaPack) => {
    if (!pack.ships?.length) return [];
    const stations =
        useCustomStations.get() && readyPackOf(polyGeoJSON.get()) === pack
            ? customStations.get().map((x) => String(x.id))
            : [];
    return pack.ships
        .filter((ship) => !isShipOn(pack, ship, stations))
        .flatMap((ship) => ship.lines);
};
