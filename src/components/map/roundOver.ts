/** After a round: where the hiders hid, as they revealed it themselves. */
import * as turf from "@turf/turf";

import { hidingRadiusUnits, mapGeoJSON } from "@/lib/context";
import { gameClock, houseRules, reveals } from "@/lib/game/ledger";
import type { Reveal } from "@/lib/game/model";
import { tokenColor } from "@/lib/hiderController";
import { mapOverlays, type Overlay } from "@/lib/mapOverlays";
import { stopSearch } from "@/lib/searchStation";
import { teamText, together } from "@/lib/team";
import { zoneRadius } from "@/lib/zoneRadius";
import { type MapArea, withinEdge } from "@/maps/engine";
import type { Units } from "@/maps/schema";

/** Closer than this, hiders share a pin. */
const SAME_SPOT_M = 25;

export const revealOverlays = (
    list: Reveal[],
    radius: number,
    unit: Units,
    gameArea: MapArea | null,
    edge: "inside" | "zone" | undefined,
    color: string,
): Overlay[] => [
    ...list.flatMap(({ station }, i): Overlay[] => [
        ...(radius > 0
            ? [
                  {
                      type: "area" as const,
                      id: `zone-${i}`,
                      area: withinEdge(
                          turf.circle([station.lng, station.lat], radius, {
                              units: unit,
                              steps: 64,
                          }),
                          gameArea,
                          edge,
                      ),
                      fill: color,
                      fillOpacity: 0.12,
                      stroke: color,
                      strong: true,
                  },
              ]
            : []),
        // Hiders of one team share a station, whose name is said once
        ...(list.findIndex(
            (r) =>
                r.station.lat === station.lat && r.station.lng === station.lng,
        ) === i
            ? [
                  {
                      type: "point" as const,
                      kind: "station" as const,
                      id: `station-${i}`,
                      lat: station.lat,
                      lng: station.lng,
                      label: station.name,
                      permanent: true,
                      side: "bottom" as const,
                  },
              ]
            : []),
    ]),
    // Hiders of one team are close to each other
    ...together(
        list.flatMap(({ name, spot }) => (spot ? [{ name, ...spot }] : [])),
        (one) => one,
        SAME_SPOT_M,
    ).map((group, i): Overlay => {
        const names = group.map((one) => one.name);
        return {
            type: "point",
            kind: "person",
            id: `spot-${i}`,
            lat: group[0].lat,
            lng: group[0].lng,
            label: `${teamText(names, names.length)} hid here`,
            player: { names, hider: true },
        };
    }),
];

export const attachRoundOver = () => {
    const draw = () => {
        const over = gameClock.get()?.foundAt != null;
        const overlays = over
            ? revealOverlays(
                  reveals.get(),
                  zoneRadius.get(),
                  hidingRadiusUnits.get(),
                  mapGeoJSON.get() as MapArea | null,
                  houseRules.get().edge,
                  tokenColor("--ring"),
              )
            : [];
        mapOverlays.setKey("reveals", overlays.length ? overlays : undefined);
    };
    let over = gameClock.get()?.foundAt != null;
    const stops = [
        gameClock.listen((clock) => {
            const now = clock?.foundAt != null;
            // Back to the whole map
            if (now && !over) stopSearch();
            over = now;
            draw();
        }),
        ...[reveals, zoneRadius, hidingRadiusUnits, mapGeoJSON].map((store) =>
            (store as { listen: (run: () => void) => () => void }).listen(draw),
        ),
    ];
    draw();
    return () => {
        stops.forEach((stop) => stop());
        mapOverlays.setKey("reveals", undefined);
    };
};
