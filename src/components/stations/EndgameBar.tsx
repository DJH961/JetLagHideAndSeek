/**
 * On the map, also while the panel is closed: the endgame being played, and
 * for seekers the offer to start or join one.
 */
import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import * as L from "leaflet";
import { BookOpen, Flag, X } from "lucide-react";
import { atom } from "nanostores";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { selectedStation } from "@/components/hider/stationsController";
import { useSure } from "@/components/hider/useSure";
import { openRulebook } from "@/components/rulebook/Rulebook";
import { Button } from "@/components/ui/button";
import { panel } from "@/lib/appearance";
import {
    disabledStations,
    disregardedStations,
    drawingQuestionKey,
    hidingRadiusUnits,
    trainStations,
} from "@/lib/context";
import { resting, stopForRest } from "@/lib/game/resting";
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
import { zoneRadius } from "@/lib/zoneRadius";
import { extractStationLabel } from "@/maps/geo-utils";

const dismissed = atom<string[]>([]);
/** The running endgame whose bar was hidden on this phone. */
const hiddenBar = atom<string | null>(null);
roundCount.listen(() => {
    dismissed.set([]);
    hiddenBar.set(null);
});
stationSearch.listen((search) => {
    if (!search) hiddenBar.set(null);
});

const slot = atom<HTMLDivElement | null>(null);

/** Where the bar goes: below the other rows at the top of the map. */
export const EndgameSlot = () => (
    <div ref={(element) => slot.set(element)} className="contents" />
);

/** The top rows are not shown in fullscreen, where the map has to have it. */
const useFullscreen = () => {
    const [full, setFull] = useState(false);
    useEffect(() => {
        const update = () => setFull(!!document.fullscreenElement);
        document.addEventListener("fullscreenchange", update);
        return () => document.removeEventListener("fullscreenchange", update);
    }, []);
    return full;
};

const HideButton = ({ onClick }: { onClick: () => void }) => (
    <Button
        variant="ghost"
        className="size-11 shrink-0"
        aria-label="Hide"
        onClick={onClick}
    >
        <X aria-hidden />
    </Button>
);

const useSuggestion = () => {
    const search = useStore(stationSearch);
    const shared = useStore(sharedEndgame);
    const selected = useStore(selectedStation);
    const zones = useStore(trainStations);
    const disregarded = useStore(disregardedStations);
    const disabled = useStore(disabledStations);
    const radius = useStore(zoneRadius);
    const unit = useStore(hidingRadiusUnits);
    const list = useStore(players);
    const closed = useStore(dismissed);
    const hiding = useStore(hider).enabled;
    const open = useStore(panel) !== "map";
    const rest = useStore(resting);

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
    const offer = hiding || rest
        ? null
        : suggestEndgame({
              current: search?.stationId ?? null,
              shared,
              // Beside a panel its card would cover what is left of the map
              selected: open ? "" : selected,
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
    // Joining changes nothing for the others
    const { sure, tap } = useSure(!!useStore(room) && kind !== "join", () =>
        stopForRest() || startSearch(id, stopId),
    );
    const text =
        kind === "join"
            ? `${who} started the endgame at ${name}`
            : kind === "selected"
              ? name
              : `Are you at ${name}?`;
    return (
        <>
            <span className="line-clamp-3 min-w-0 flex-1 break-words leading-tight">
                {text}
            </span>
            <Button
                className="h-11 shrink-0 px-3"
                aria-label={
                    kind === "join"
                        ? `Join the endgame at ${name}`
                        : `Start endgame here: ${name}`
                }
                onClick={tap}
            >
                <Flag aria-hidden />
                {kind === "join" ? "Join" : sure ? "Yes, for all" : "Start endgame"}
            </Button>
            <HideButton
                onClick={() =>
                    // A tapped station is offered again when tapped again
                    kind === "selected"
                        ? selectedStation.set("")
                        : dismissed.set([...dismissed.get(), key])
                }
            />
        </>
    );
}

export const EndgameBar = () => {
    const search = useStore(stationSearch);
    const found = useStore(searchState);
    const shared = useStore(sharedEndgame);
    const hidden = useStore(hiddenBar);
    const { pick } = useStore(mapPick);
    const drawing = useStore(drawArea);
    const drawingKey = useStore(drawingQuestionKey);
    const target = useStore(slot);
    const full = useFullscreen();
    const { offer, nameOf } = useSuggestion();
    const ref = useRef<HTMLDivElement>(null);
    const stop = useSure(!!useStore(room) && !search?.hider, endSearch);
    // The bar of MapBar takes the same place
    const shown =
        (!!search || !!offer) && !pick && !drawing && drawingKey === -1;
    const inMap = full || !target;
    // Another station, or somebody starting anew, shows it again
    const event =
        search &&
        (search.hider
            ? search.stationId
            : `${search.stationId}:${shared?.id}:${shared?.at}`);
    const folded = !offer && !!search && hidden === event;

    useEffect(() => {
        if (!ref.current) return;
        L.DomEvent.disableClickPropagation(ref.current);
        L.DomEvent.disableScrollPropagation(ref.current);
    }, [shown, inMap, folded]);

    if (!shown) return null;

    const ready = found?.state === "ready" ? found : null;
    const name = ready ? ready.name : "…";
    const look = inMap
        ? "jl-bar"
        : "jl-endgame pointer-events-auto flex w-[calc(100%-3.5rem)] max-w-[420px] items-center gap-1 self-start rounded-md border border-input bg-card py-0.5 pl-3 pr-0.5 text-[15px] text-card-foreground shadow-md";

    const bar = folded ? (
        <div
            ref={ref}
            className={
                inMap
                    ? "jl-bar jl-bar-pill"
                    : "jl-endgame pointer-events-auto self-start"
            }
        >
            <button
                type="button"
                aria-label={`Show the endgame at ${name}`}
                onClick={() => hiddenBar.set(null)}
                className="flex h-10 items-center gap-1.5 rounded-full border border-input bg-card px-3 text-[13px] font-semibold text-card-foreground shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                <Flag aria-hidden className="size-4" />
                {search!.hider ? "Your zone" : "Endgame"}
            </button>
        </div>
    ) : (
        <div ref={ref} className={look} role="status">
            {offer ? (
                // One row only; hiding it brings the running endgame back
                <Offer key={offer.key} offer={offer} name={nameOf(offer.id)} />
            ) : (
                <>
                    <span className="min-w-0 flex-1 leading-tight">
                        <span className="block truncate">
                            <span className="sr-only">
                                {search!.hider ? "Your zone: " : "Endgame at "}
                            </span>
                            <b>{name}</b>
                        </span>
                        {ready && ready.problems.length > 0 ? (
                            <span className="block truncate text-[13px] text-destructive">
                                {ready.problems[0]}
                            </span>
                        ) : (
                            ready &&
                            !search!.hider && (
                                <span className="block truncate text-[13px] tabular-nums">
                                    {shareText(
                                        turf.area(ready.remaining) /
                                            turf.area(ready.zone),
                                    )}{" "}
                                    left, {areaText(turf.area(ready.remaining))}
                                </span>
                            )
                        )}
                    </span>
                    <Button
                        variant="outline"
                        className="h-11 shrink-0 px-3"
                        aria-label={
                            search!.hider || stop.sure
                                ? undefined
                                : "Stop endgame"
                        }
                        onClick={search!.hider ? stopSearch : stop.tap}
                    >
                        {search!.hider
                            ? "Close"
                            : stop.sure
                              ? "Stop for all?"
                              : "Stop"}
                    </Button>
                    <Button
                        variant="ghost"
                        className="size-11 shrink-0 max-md:hidden"
                        aria-label="Rules"
                        onClick={() => openRulebook("endgame")}
                    >
                        <BookOpen aria-hidden />
                    </Button>
                    <HideButton onClick={() => hiddenBar.set(event)} />
                </>
            )}
        </div>
    );
    return inMap ? bar : createPortal(bar, target);
};
