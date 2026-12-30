/** One station: whether it is possible, its lines, and what to do with it. */
import { useStore } from "@nanostores/react";
import {
    Check,
    CircleSlash,
    ExternalLink,
    EyeOff,
    House,
    type LucideIcon,
    MapPinned,
    Navigation,
    ScanSearch,
    Undo2,
} from "lucide-react";
import { useEffect } from "react";

import {
    cancelSelection,
    retrySelection,
    selectedStation,
    selectionNotices,
    selectionStatus,
    shownStation,
} from "@/components/hider/stationsController";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { Pair } from "@/components/tabs/parts";
import { disregardedStations } from "@/lib/context";
import { stopForRest } from "@/lib/game/resting";
import { mapsPointUrl, mapsRouteUrl } from "@/lib/googleMaps";
import { hider } from "@/lib/hider";
import { numbers } from "@/lib/numbering";
import { scrollToId } from "@/lib/panelPages";
import { curseTitle } from "@/lib/questionStyle";
import { startSearch } from "@/lib/searchStation";
import { cn } from "@/lib/utils";
import { allStops } from "@/maps/geo-utils";
import { serviceNotes } from "@/maps/service";

import { SEARCH_SIGN } from "./SearchPage";
import { idOf, useData } from "./stationData";
import { Notices, Status } from "./Status";
import { LineBadges, openLine, useHideHere } from "./StopLines";

/** As a `Tile`, but a link, which phones open in the right app. */
const LinkTile = ({
    icon: Icon,
    label,
    about,
    href,
}: {
    icon: LucideIcon;
    label: string;
    /** For screen readers. */
    about: string;
    href: string;
}) => (
    <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={about}
        className="flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-md border border-input bg-card px-0.5 py-1 text-center text-xs leading-tight text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
        <Icon className="size-5 shrink-0" aria-hidden />
        <span className="max-w-full break-words">{label}</span>
    </a>
);

export const toggleDisregard = (id: string, off: boolean) => {
    const others = disregardedStations.get().filter((x) => x !== id);
    disregardedStations.set(off ? [...others, id] : others);
};

export const StationPage = ({ id }: { id: string }) => {
    const { places, badgesOf, possible, out, controls, known } = useData();
    const mark = useStore(shownStation)!;
    const checking = useStore(selectionStatus);
    const notices = useStore(selectionNotices);
    const note = useStore(serviceNotes)[id];
    const hiding = useStore(hider).enabled;
    const numberOf = useStore(numbers);
    const place = places?.find((x) =>
        allStops([x]).some((stop) => idOf(stop) === id),
    );
    const hideHere = useHideHere(place);

    // Back in the list, all stations are on the map again
    useEffect(
        () => () => {
            selectedStation.set("");
            shownStation.set(null);
        },
        [],
    );

    const { name, lat, lng } = mark;
    const own = place ? idOf(place) : id;
    const why = out.get(own);
    const isLeft = possible.has(own);
    const badges = place ? badgesOf(place) : [];
    const at = { lat, lng };
    const osm = id.includes("/")
        ? `https://www.openstreetmap.org/${id}`
        : `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;
    const canDisregard = controls && (isLeft || why?.disregarded);

    return (
        <>
            {(isLeft || why || known) && (
                <p className="flex items-start gap-2 px-4 text-[15px]">
                    {isLeft ? (
                        <Check className="mt-0.5 size-5 shrink-0" aria-hidden />
                    ) : (
                        <CircleSlash
                            className="mt-0.5 size-5 shrink-0 text-muted-foreground"
                            aria-hidden
                        />
                    )}
                    <span className="min-w-0 flex-1">
                        <span className="block font-semibold">
                            {isLeft
                                ? "Still possible"
                                : why?.disregarded
                                  ? "Disregarded"
                                  : why
                                    ? `Out: ${why.why}`
                                    : "Not in play"}
                        </span>
                        {why && !why.disregarded && (
                            <span className="block text-[13px] tabular-nums text-muted-foreground">
                                {why.partly
                                    ? "Part of its zone is still open. Check it if an answer came from the hiders' own spot."
                                    : "No part of its zone is left."}
                                {why.earlier &&
                                    ` The station itself is out since ${
                                        curseTitle(why.earlier) ??
                                        `question ${numberOf.get(why.earlier.key)}`
                                    }.`}
                            </span>
                        )}
                        {note && (
                            <span className="block text-[13px] text-muted-foreground">
                                {note}
                            </span>
                        )}
                    </span>
                </p>
            )}
            {badges.length > 0 && (
                <div className="px-4">
                    <LineBadges badges={badges} all onPick={openLine} />
                </div>
            )}
            <Status
                status={checking}
                loading="Checking the selected zone…"
                failed="Could not check this zone."
                onCancel={cancelSelection}
                onRetry={retrySelection}
            />
            <Notices list={notices} />
            <Pair className="mx-2 empty:hidden">
                {hideHere && (
                    <button
                        type="button"
                        className={primaryClass}
                        onClick={hideHere}
                    >
                        <House aria-hidden className="size-4 shrink-0" />
                        Hide here
                    </button>
                )}
                {!hiding && isLeft && (
                    <button
                        type="button"
                        className={primaryClass}
                        onClick={() => {
                            if (stopForRest()) return;
                            startSearch(own);
                            scrollToId(SEARCH_SIGN);
                        }}
                    >
                        <ScanSearch aria-hidden className="size-4 shrink-0" />
                        Search this zone
                    </button>
                )}
                {canDisregard && (
                    <button
                        type="button"
                        className={cn(actionClass)}
                        onClick={() => toggleDisregard(own, isLeft)}
                    >
                        {isLeft ? (
                            <EyeOff aria-hidden className="size-4 shrink-0" />
                        ) : (
                            <Undo2 aria-hidden className="size-4 shrink-0" />
                        )}
                        {isLeft ? "Disregard" : "Bring back"}
                    </button>
                )}
            </Pair>
            <div className="mx-2 grid grid-cols-3 gap-1">
                <LinkTile
                    icon={MapPinned}
                    label="Google Maps"
                    about={`${name}: open in Google Maps`}
                    href={mapsPointUrl(at)}
                />
                <LinkTile
                    icon={Navigation}
                    label="Route there"
                    about={`${name}: route in Google Maps`}
                    href={mapsRouteUrl(at)}
                />
                <LinkTile
                    icon={ExternalLink}
                    label="OpenStreetMap"
                    about={`${name}: open in OpenStreetMap`}
                    href={osm}
                />
            </div>
        </>
    );
};
