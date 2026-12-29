import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import { Dices } from "lucide-react";
import { useMemo } from "react";

import { useDisplayUnit } from "@/components/cards/shared";
import { PreviewMap } from "@/components/curses/PreviewMap";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { pickOnMap } from "@/components/hider/useStationList";
import { panel, showQuestion } from "@/lib/appearance";
import { leafletMapContext } from "@/lib/context";
import { formatDistance } from "@/lib/edition";
import { spotOverlays, zoneKm } from "@/lib/game/photoSpotMap";
import {
    drawSpotFor,
    randomSpots,
    spotPlace,
    windName,
} from "@/lib/game/randomSpot";
import { mapsPointUrl } from "@/lib/googleMaps";
import { hider, hidesLocation } from "@/lib/hider";
import type { Overlay } from "@/lib/mapOverlays";

const small = "px-1 text-[13px]";

/** For the hiders: where to take the photo of a random place. */
export const RandomSpot = ({ askKey }: { askKey: number }) => {
    const spot = useStore(randomSpots)[askKey];
    const { station } = useStore(hider);
    const hidden = useStore(hidesLocation);
    const radius = useStore(zoneKm);
    const unit = useDisplayUnit();
    const overlays = useMemo((): Overlay[] => {
        if (!spot || !station) return [];
        return [
            {
                type: "area",
                id: "zone",
                area: turf.circle([station.lng, station.lat], radius, {
                    units: "kilometers",
                }),
                fill: "#0072B2",
                fillOpacity: 0,
                stroke: "#0072B2",
            },
            {
                type: "point",
                id: "station",
                kind: "station",
                lat: station.lat,
                lng: station.lng,
                label: station.name,
            },
            ...spotOverlays("preview", station, radius, spot),
        ];
    }, [spot, station, radius]);

    if (!station) {
        return (
            <p className="text-[15px]">
                Choose your station first, then the app rolls the place.
            </p>
        );
    }
    if (hidden) {
        return (
            <p className="text-[15px]">
                Your location is hidden on this phone. Show it again to see the
                place.
            </p>
        );
    }
    if (!spot) {
        return (
            <button
                type="button"
                className={primaryClass}
                onClick={() => drawSpotFor(askKey)}
            >
                <Dices aria-hidden className="size-5" />
                Roll my place
            </button>
        );
    }
    const place = spotPlace(station, radius, spot);
    const away = turf.convertLength(radius * spot.share, "kilometers", unit);
    const showLarge = () => {
        panel.set("map");
        pickOnMap("Tap the map to go back.", () =>
            showQuestion(askKey, "questions"),
        );
        const [west, south, east, north] = turf.bbox(
            turf.circle([station.lng, station.lat], radius, {
                units: "kilometers",
            }),
        );
        leafletMapContext.get()?.fitBounds(
            [
                [south, west],
                [north, east],
            ],
            {
                animate: false,
                paddingTopLeft: [10, 130],
                paddingBottomRight: [10, 80],
            },
        );
    };
    return (
        <div className="flex flex-col gap-2">
            <p className="text-[15px]">
                Go{" "}
                <b>
                    {formatDistance({ value: away, unit })}{" "}
                    {windName(spot.bearing)}
                </b>{" "}
                of your station ({spot.bearing}°). Face{" "}
                <b>{windName(spot.facing)}</b> ({spot.facing}°) and take the
                photo.
            </p>
            <PreviewMap
                label="Show the place on the big map"
                around={{
                    lat: station.lat,
                    lng: station.lng,
                    metres: radius * 1100,
                }}
                overlays={overlays}
                onOpen={showLarge}
            />
            <div className="flex gap-2 [&>*]:min-w-0 [&>*]:flex-1">
                <button
                    type="button"
                    className={`${actionClass} ${small}`}
                    onClick={showLarge}
                >
                    Full map
                </button>
                <a
                    href={mapsPointUrl(place)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${actionClass} ${small}`}
                >
                    Google Maps
                </a>
                <button
                    type="button"
                    className={`${actionClass} ${small}`}
                    onClick={() => drawSpotFor(askKey)}
                >
                    Cannot get there
                </button>
            </div>
            <p className="text-[13px] text-muted-foreground">
                “Cannot get there” rolls another place. Only this phone shows
                it, until the photo is sent.
            </p>
        </div>
    );
};
