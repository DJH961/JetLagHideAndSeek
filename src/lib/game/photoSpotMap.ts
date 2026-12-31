/**
 * The rolled place of a random photo on the hiders' own map: where to stand,
 * which way to face. It is there from the roll until the question is answered.
 */
import * as turf from "@turf/turf";
import { computed } from "nanostores";

import { hidingRadiusUnits } from "@/lib/context";
import { hider, hidesLocation } from "@/lib/hider";
import { mapOverlays, type Overlay } from "@/lib/mapOverlays";
import { zoneRadius } from "@/lib/zoneRadius";

import { asks, replies } from "./ledger";
import { photoSubject } from "./photoRules";
import {
    RANDOM_PHOTO,
    type RandomSpot,
    randomSpots,
    spotPlace,
    windName,
} from "./randomSpot";

type Place = { lat: number; lng: number };

/** Radius of the zone in kilometres. */
export const zoneKm = computed(
    [zoneRadius, hidingRadiusUnits],
    (radius, unit) => turf.convertLength(radius, unit, "kilometers"),
);

/** Where to stand, with a line from the station, and an arrow to look along. */
export const spotOverlays = (
    id: string,
    station: Place,
    km: number,
    spot: RandomSpot,
): Overlay[] => {
    const place = spotPlace(station, km, spot);
    const [lng, lat] = turf.destination(
        [place.lng, place.lat],
        km * 0.7,
        spot.facing,
        { units: "kilometers" },
    ).geometry.coordinates;
    // The name stands behind the photographer, out of the arrow's way
    const east = spot.facing > 0 && spot.facing < 180;
    return [
        {
            // What the camera sees, about
            type: "area",
            id: `${id}-view`,
            area: turf.sector(
                [place.lng, place.lat],
                km * 0.6,
                spot.facing - 25,
                spot.facing + 25,
                { units: "kilometers" },
            ),
            fill: "#D55E00",
            fillOpacity: 0.45,
            stroke: "#D55E00",
            strong: true,
        },
        {
            type: "split",
            id: `${id}-facing`,
            from: place,
            to: { lat, lng },
            reach: 0,
            way: true,
            plain: true,
            label: `Face ${windName(spot.facing)}`,
        },
        {
            type: "point",
            id: `${id}-place`,
            kind: "place",
            ...place,
            label: "Photo from here",
            permanent: true,
            side: east ? "left" : "right",
            from: { lat: station.lat, lng: station.lng },
        },
    ];
};

/** Those still to be taken; none while the hiders' place is hidden. */
export const openSpots = computed(
    [randomSpots, asks, replies, hider, hidesLocation, zoneKm],
    (spots, list, answered, { enabled, station }, hidden, km): Overlay[] => {
        if (!enabled || !station || hidden) return [];
        return list
            .filter(
                (ask) =>
                    ask.subject === photoSubject(RANDOM_PHOTO) &&
                    spots[ask.key] &&
                    !answered.some((r) => r.key === ask.key),
            )
            .flatMap((ask) =>
                spotOverlays(`photo-${ask.key}`, station, km, spots[ask.key]),
            );
    },
);

export const startPhotoSpots = () => {
    const stop = openSpots.subscribe((overlays) =>
        mapOverlays.setKey(
            "photo",
            overlays.length ? [...overlays] : undefined,
        ),
    );
    return () => {
        stop();
        mapOverlays.setKey("photo", undefined);
    };
};
