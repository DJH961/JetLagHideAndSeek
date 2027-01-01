/** After a round: where the hiders hid, as they revealed it themselves. */
import * as turf from "@turf/turf";

import { hidingRadiusUnits, mapGeoJSON } from "@/lib/context";
import { gameClock, houseRules, reveals } from "@/lib/game/ledger";
import type { Reveal } from "@/lib/game/model";
import { tokenColor } from "@/lib/hiderController";
import { mapOverlays, type Overlay } from "@/lib/mapOverlays";
import { stopSearch } from "@/lib/searchStation";
import { MARKER_PX, metresOnMap, onZoom } from "@/lib/seekersOnMap";
import { TEAM_SIZE, teamHead, teamText, together } from "@/lib/team";
import { zoneRadius } from "@/lib/zoneRadius";
import { type MapArea, withinEdge } from "@/maps/engine";
import type { Units } from "@/maps/schema";

/** Closer than this, hiders share a pin. */
const SAME_SPOT_M = 50;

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
];

/** `total`: of so many hiders, also those who did not say where they were. */
export const hiderPins = (
    list: Reveal[],
    total: number,
    within = SAME_SPOT_M,
): Overlay[] =>
    together(
        list.flatMap(({ name, spot }) => (spot ? [{ name, ...spot }] : [])),
        (one) => one,
        within,
    ).map((group, i): Overlay => {
        const names = group.map((one) => one.name);
        const who = teamText(names, names.length);
        const head = teamHead(names.length, total, "hiders");
        return {
            type: "point",
            kind: "person",
            id: `spot-${i}`,
            lat: group[0].lat,
            lng: group[0].lng,
            label: head ? `${head} hid here\n${who}` : `${who} hid here`,
            player: {
                names,
                hider: true,
                all: names.length >= TEAM_SIZE && names.length >= total,
            },
        };
    });

export const attachRoundOver = () => {
    let zones: Overlay[] = [];
    // Apart from the zones, which would be drawn anew with every zoom
    const drawPins = () => {
        const clock = gameClock.get();
        const list = reveals.get();
        const pins =
            clock?.foundAt != null
                ? hiderPins(
                      list,
                      Math.max(list.length, clock.hiders?.length ?? 0),
                      Math.max(SAME_SPOT_M, metresOnMap(MARKER_PX)),
                  )
                : [];
        const overlays = [...zones, ...pins];
        if (overlays.length || mapOverlays.get().reveals) {
            mapOverlays.setKey(
                "reveals",
                overlays.length ? overlays : undefined,
            );
        }
    };
    const draw = () => {
        const over = gameClock.get()?.foundAt != null;
        zones = over
            ? revealOverlays(
                  reveals.get(),
                  zoneRadius.get(),
                  hidingRadiusUnits.get(),
                  mapGeoJSON.get() as MapArea | null,
                  houseRules.get().edge,
                  tokenColor("--ring"),
              )
            : [];
        drawPins();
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
    stops.push(onZoom(drawPins));
    return () => {
        stops.forEach((stop) => stop());
        mapOverlays.setKey("reveals", undefined);
    };
};
