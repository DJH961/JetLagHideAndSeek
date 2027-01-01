/**
 * On the map, also while the panel is closed: the one zone the seekers search,
 * and the offer to search a tapped one or join another seeker. Hiders only get
 * the way back from the map of their own zone.
 */
import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import * as L from "leaflet";
import { atom } from "nanostores";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { endgameNews } from "@/components/EndgameBanner";
import { IconTile, Line, lineAction, lineMain } from "@/components/game/Line";
import { Top } from "@/components/game/Top";
import { selectedStation } from "@/components/hider/stationsController";
import {
    BookOpen,
    Map as MapIcon,
    MapPin,
    ScanSearch,
    TriangleAlert,
    Users,
    X,
} from "@/components/icons";
import { openRulebook } from "@/components/rulebook/Rulebook";
import { Button } from "@/components/ui/button";
import { panel } from "@/lib/appearance";
import {
    disabledStations,
    disregardedStations,
    drawingQuestionKey,
    trainStations,
} from "@/lib/context";
import { gameClock } from "@/lib/game/ledger";
import { resting, stopForRest } from "@/lib/game/resting";
import { hider } from "@/lib/hider";
import { drawArea, mapPick } from "@/lib/mapOverlays";
import {
    areaText,
    endSearch,
    percentText,
    searchState,
    sharedEndgame,
    shareText,
    startSearch,
    stationSearch,
    stopSearch,
    suggestEndgame,
    type Suggestion,
    zoneAnswer,
    zoneLeft,
} from "@/lib/searchStation";
import { roundCount } from "@/lib/share/gameEvents";
import { room } from "@/lib/share/roomSession";
import { RANK, topOpen } from "@/lib/topItems";
import { extractStationLabel } from "@/maps/geo-utils";
import { stationName } from "@/maps/stations";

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

const topSlot = atom<HTMLDivElement | null>(null);

/** Where the running search goes: into the list of the row on top. */
export const SearchSlot = () => (
    <div ref={(element) => topSlot.set(element)} className="empty:hidden" />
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

const pill =
    "flex h-10 items-center gap-1.5 rounded-full border border-input bg-card px-3 text-[13px] font-semibold text-card-foreground shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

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

/** The name of a shared station, also while the zones are not on the map. */
const useSharedName = (id: string | undefined, known: boolean) => {
    const [found, setFound] = useState<{ id: string; name: string }>();
    useEffect(() => {
        if (!id || known) return;
        const controller = new AbortController();
        stationName(id, controller.signal)
            .then((name) => name && setFound({ id, name }))
            // It stays without a name
            .catch(() => {});
        return () => controller.abort();
    }, [id, known]);
    return found?.id === id ? found?.name : undefined;
};

const useSuggestion = () => {
    const search = useStore(stationSearch);
    const shared = useStore(sharedEndgame);
    const selected = useStore(selectedStation);
    const zones = useStore(trainStations);
    const disregarded = useStore(disregardedStations);
    const disabled = useStore(disabledStations);
    const closed = useStore(dismissed);
    const hiding = useStore(hider).enabled;
    const open = useStore(panel) !== "map";
    const rest = useStore(resting);
    const over = useStore(gameClock)?.foundAt != null;

    const out = new Set([...disregarded, ...disabled]);
    const stations = zones
        .map((x) => x.properties)
        .filter((x) => !out.has(x.properties.id));
    const zoneOf = (id?: string) =>
        zones.find((x) => x.properties.properties.id === id);
    const sharedName = useSharedName(
        hiding ? undefined : shared?.id,
        !!zoneOf(shared?.id),
    );
    const nameOf = (id: string) => {
        const found = zoneOf(id);
        if (found) return String(extractStationLabel(found.properties));
        return (id === shared?.id && sharedName) || "a station";
    };
    // Hiders are never told what the seekers chose
    const offer =
        hiding || rest || over
            ? null
            : suggestEndgame({
                  current: search?.stationId ?? null,
                  shared,
                  // Beside a panel its card would cover what is left of the map
                  selected: open ? "" : selected,
                  stations,
                  dismissed: closed,
              });
    return { offer, nameOf };
};

function Offer({ offer, name }: { offer: Suggestion; name: string }) {
    const myName = useStore(room)?.name;
    const { kind, id, stopId, by, key } = offer;
    const who = by && by !== myName ? by : by ? "You" : "A seeker";
    const text =
        kind === "join"
            ? `${who} ${who === "You" ? "are" : "is"} searching ${name}`
            : kind === "selected"
              ? name
              : `Only ${name} is left`;
    return (
        <>
            <IconTile Icon={kind === "join" ? Users : MapPin} />
            <span className="line-clamp-3 min-w-0 flex-1 break-words text-[15px] font-semibold leading-tight">
                {text}
            </span>
            <button
                type="button"
                className={lineMain}
                aria-label={
                    kind === "join"
                        ? `Also search ${name}`
                        : `Search the zone of ${name}`
                }
                onClick={() => stopForRest() || startSearch(id, stopId)}
            >
                {kind === "join" ? "Join" : "Search zone"}
            </button>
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
    const banner = useStore(endgameNews);
    const alone = useStore(zoneAnswer);
    // The bar of MapBar takes the same place
    const shown =
        (!!search || !!offer) && !pick && !drawing && drawingKey === -1;
    const inMap = full || !target;
    const top = useStore(topSlot);
    // Only an offer has to be on the map itself
    const inTop = !inMap && !!top && !!search && !search.hider && !offer;
    // Another station, or somebody starting anew, shows it again
    const event = search && `${search.stationId}:${shared?.id}:${shared?.at}`;
    const folded = !offer && !!search && hidden === event;

    useEffect(() => {
        if (!ref.current) return;
        L.DomEvent.disableClickPropagation(ref.current);
        L.DomEvent.disableScrollPropagation(ref.current);
    }, [shown, inMap, inTop, folded]);

    if (!shown) return null;

    if (search?.hider) {
        const { row, share } =
            found?.state === "ready" ? zoneLeft(found, alone) : {};
        const which = !row
            ? "All answers"
            : row.number
              ? `Q${row.number} alone`
              : "This answer alone";
        const left =
            // Without answers all of it is left
            share !== undefined &&
            (row || share < 0.995) &&
            `${which}: ${percentText(share)} left`;
        const whole = (
            <div
                ref={ref}
                className={
                    inMap
                        ? "jl-bar jl-bar-pill"
                        : "jl-endgame flex flex-wrap items-center gap-1 self-start"
                }
            >
                {left && (
                    <p
                        role="status"
                        className="rounded-md border border-input bg-card px-2.5 py-1 text-[13px] font-semibold tabular-nums text-card-foreground"
                    >
                        {left}
                    </p>
                )}
                {!banner && (
                    <button
                        type="button"
                        onClick={stopSearch}
                        className={`${pill} pointer-events-auto`}
                    >
                        <MapIcon aria-hidden className="size-4" />
                        Show the whole map
                    </button>
                )}
            </div>
        );
        return inMap ? whole : createPortal(whole, target);
    }

    const ready = found?.state === "ready" ? found : null;
    const name = ready ? ready.name : "…";
    const left =
        ready && shareText(turf.area(ready.remaining) / turf.area(ready.zone));
    const problem = ready?.problems[0];
    const detail = problem ? (
        <span className="font-semibold text-foreground">{problem}</span>
    ) : (
        ready && `${left} left, ${areaText(turf.area(ready.remaining))}`
    );
    const rules = (
        <Button
            variant="ghost"
            className="size-11 shrink-0 max-md:hidden"
            aria-label="Rules"
            onClick={() => openRulebook("endgame")}
        >
            <BookOpen aria-hidden />
        </Button>
    );
    const back = (
        <button
            type="button"
            className={lineAction}
            aria-label="Back to the whole map"
            onClick={() => {
                endSearch();
                topOpen.set(false);
            }}
        >
            Whole map
        </button>
    );
    if (inTop) {
        return createPortal(
            <div ref={ref}>
                <Top
                    id="search"
                    rank={RANK.search}
                    Icon={problem ? TriangleAlert : ScanSearch}
                    text={name}
                    end={left ?? undefined}
                    tone={problem ? "warn" : undefined}
                    about={[
                        `search-${search.stationId}`,
                        ...(problem ? ["problem"] : []),
                    ]}
                />
                <Line
                    id="search"
                    Icon={problem ? TriangleAlert : ScanSearch}
                    tone={problem ? "warn" : undefined}
                    title={`Searching ${name}`}
                    detail={detail}
                    action={
                        <>
                            {back}
                            {rules}
                        </>
                    }
                />
            </div>,
            top,
        );
    }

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
                aria-label={`Show the search at ${name}`}
                onClick={() => hiddenBar.set(null)}
                className={pill}
            >
                <ScanSearch aria-hidden className="size-4" />
                Searching
            </button>
        </div>
    ) : (
        <div
            ref={ref}
            className={
                inMap
                    ? "jl-bar !gap-2 !rounded-xl !py-1.5 !pl-2 !pr-0"
                    : "jl-endgame jl-appear pointer-events-auto flex w-[calc(100%-3.5rem)] max-w-[420px] self-start items-center gap-2 rounded-xl border border-border bg-card py-1.5 pl-2 text-card-foreground shadow-lg"
            }
            role="status"
        >
            {offer ? (
                // One row only; hiding it brings the running endgame back
                <Offer key={offer.key} offer={offer} name={nameOf(offer.id)} />
            ) : (
                <>
                    <IconTile Icon={ScanSearch} />
                    <span className="min-w-0 flex-1 leading-tight">
                        <span className="block truncate text-[15px] font-semibold">
                            Searching {name}
                        </span>
                        {detail && (
                            <span className="block truncate text-[13px] tabular-nums text-muted-foreground">
                                {detail}
                            </span>
                        )}
                    </span>
                    {back}
                    {rules}
                    <HideButton onClick={() => hiddenBar.set(event)} />
                </>
            )}
        </div>
    );
    return inMap ? bar : createPortal(bar, target);
};
