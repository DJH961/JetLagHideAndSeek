/**
 * On the map, also while the panel is closed: the endgame being played, and
 * for seekers the offer to start or join one.
 */
import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import * as L from "leaflet";
import { Flag, X } from "lucide-react";
import { atom } from "nanostores";
import { useEffect, useRef } from "react";

import { selectedStation } from "@/components/hider/stationsController";
import { Button } from "@/components/ui/button";
import {
    disabledStations,
    disregardedStations,
    drawingQuestionKey,
    hidingRadius,
    hidingRadiusUnits,
    trainStations,
} from "@/lib/context";
import { hider } from "@/lib/hider";
import { drawArea, mapPick } from "@/lib/mapOverlays";
import {
    areaText,
    endSearch,
    searchState,
    sharedEndgame,
    shareText,
    startSearch,
    stationSearch,
    stopSearch,
    suggestEndgame,
    type Suggestion,
} from "@/lib/searchStation";
import { serverNow } from "@/lib/share/endgame";
import { roundCount } from "@/lib/share/gameEvents";
import { LOCATION_FRESH_MS, players } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { extractStationLabel } from "@/maps/geo-utils";

const dismissed = atom<string[]>([]);
roundCount.listen(() => dismissed.set([]));

const useSuggestion = () => {
    const search = useStore(stationSearch);
    const shared = useStore(sharedEndgame);
    const selected = useStore(selectedStation);
    const zones = useStore(trainStations);
    const disregarded = useStore(disregardedStations);
    const disabled = useStore(disabledStations);
    const radius = useStore(hidingRadius);
    const unit = useStore(hidingRadiusUnits);
    const list = useStore(players);
    const closed = useStore(dismissed);
    const hiding = useStore(hider).enabled;

    const out = new Set([...disregarded, ...disabled]);
    const stations = zones
        .map((x) => x.properties)
        .filter((x) => !out.has(x.properties.id));
    const nameOf = (id: string) => {
        const found = zones.find((x) => x.properties.properties.id === id);
        return found
            ? String(extractStationLabel(found.properties))
            : "a station";
    };
    const own = list.find((x) => x.isMe)?.location;

    // Hiders are never told what the seekers chose
    const offer = hiding
        ? null
        : suggestEndgame({
              current: search?.stationId ?? null,
              shared,
              selected,
              stations,
              me: own && serverNow() - own.at < LOCATION_FRESH_MS ? own : null,
              radius,
              unit,
              dismissed: closed,
          });
    return { offer, nameOf };
};

function Offer({ offer, name }: { offer: Suggestion; name: string }) {
    const myName = useStore(room)?.name;
    const { kind, id, stopId, by, key } = offer;
    const who = by && by !== myName ? by : by ? "You" : "A seeker";
    return (
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
            <span className="min-w-0 grow basis-full break-words">
                {kind === "join"
                    ? `${who} started the endgame at ${name}`
                    : kind === "selected"
                      ? name
                      : `Are you at ${name}?`}
            </span>
            <Button className="h-11" onClick={() => startSearch(id, stopId)}>
                <Flag aria-hidden />
                {kind === "join"
                    ? "Join"
                    : kind === "selected"
                      ? "Endgame here"
                      : "Start the endgame here"}
            </Button>
            <Button
                variant="outline"
                className="size-11 shrink-0"
                aria-label="Dismiss"
                onClick={() =>
                    // A tapped station is offered again when tapped again
                    kind === "selected"
                        ? selectedStation.set("")
                        : dismissed.set([...dismissed.get(), key])
                }
            >
                <X aria-hidden />
            </Button>
        </div>
    );
}

export const EndgameBar = () => {
    const search = useStore(stationSearch);
    const found = useStore(searchState);
    const { pick } = useStore(mapPick);
    const drawing = useStore(drawArea);
    const drawingKey = useStore(drawingQuestionKey);
    const { offer, nameOf } = useSuggestion();
    const ref = useRef<HTMLDivElement>(null);
    // The bar of MapBar takes the same place
    const shown =
        (!!search || !!offer) && !pick && !drawing && drawingKey === -1;

    useEffect(() => {
        if (!ref.current) return;
        L.DomEvent.disableClickPropagation(ref.current);
        L.DomEvent.disableScrollPropagation(ref.current);
    }, [shown]);

    if (!shown) return null;

    const ready = found?.state === "ready" ? found : null;
    const name = ready ? ready.name : "…";
    return (
        <div ref={ref} className="jl-bar flex-wrap" role="status">
            {search && (
                <div className="flex w-full items-center justify-between gap-2">
                    <span className="min-w-0 break-words">
                        {search.hider ? "Your zone: " : "Endgame at "}
                        <b>{name}</b>
                        {ready && !search.hider && (
                            <span className="block text-[13px] tabular-nums">
                                {shareText(
                                    turf.area(ready.remaining) /
                                        turf.area(ready.zone),
                                )}{" "}
                                of the zone left (
                                {areaText(turf.area(ready.remaining))})
                            </span>
                        )}
                        {ready && ready.problems.length > 0 && (
                            <span className="block text-[13px] text-destructive">
                                {ready.problems[0]}
                            </span>
                        )}
                    </span>
                    <Button
                        variant="outline"
                        className="h-11 shrink-0"
                        onClick={search.hider ? stopSearch : endSearch}
                    >
                        {search.hider ? "Stop" : "End"}
                    </Button>
                </div>
            )}
            {offer && <Offer offer={offer} name={nameOf(offer.id)} />}
        </div>
    );
};
