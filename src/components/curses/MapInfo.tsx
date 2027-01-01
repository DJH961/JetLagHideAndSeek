/**
 * Curses that give away map information: what the seekers will learn, shown to
 * the hiders before they send it, and its entry in the list of questions.
 */
import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import { useEffect, useMemo, useRef, useState } from "react";

import { BUTTON } from "@/components/cards/shared";
import { distanceText } from "@/components/EndgameBanner";
import { CurseBadge } from "@/components/game/CardCount";
import {
    actionClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { pickOnMap, stationOf } from "@/components/hider/useStationList";
import { ChevronDown, Eye, EyeOff, MapPin } from "@/components/icons";
import { Note } from "@/components/share/parts";
import {
    colorblindMode,
    focusedQuestion,
    panel,
    showQuestion,
} from "@/lib/appearance";
import {
    leafletMapContext,
    questions,
    updateQuestionData,
} from "@/lib/context";
import { metres, type Spot } from "@/lib/game/cursePlace";
import { forSize } from "@/lib/game/curseSpecs";
import { gameNow, second, sizeNow } from "@/lib/game/ledger";
import {
    farInfo,
    groupsAt,
    holdsFor,
    infoText,
    type Shown,
    sideInfo,
    stationsFitting,
    takeBack,
} from "@/lib/game/mapInfo";
import type { Curse, MapInfo, Place } from "@/lib/game/model";
import { seekersAt } from "@/lib/game/travelAgent";
import { hider, hidesLocation } from "@/lib/hider";
import { mapOverlays, type Overlay } from "@/lib/mapOverlays";
import { questionStatus, retryQuestion } from "@/lib/questionStatus";
import { curseTitle } from "@/lib/questionStyle";
import { players } from "@/lib/share/gameRoom";
import { cn } from "@/lib/utils";
import type { Question } from "@/maps/schema";

import { infoOverlays } from "./infoOverlays";
import { type CustomShown, PlaceHidden, WhichSeeker } from "./parts";
import { PreviewMap } from "./PreviewMap";
import { usePossible } from "./usePossible";

const Tap = ({
    label,
    hint,
    onPick,
    hide,
}: {
    label: string;
    hint: string;
    onPick: (at: Spot) => void;
    hide: CustomShown;
}) => (
    <button
        type="button"
        className={actionClass}
        onClick={() => {
            hide(true);
            pickOnMap(hint, (lat, lng) => {
                onPick({ lat, lng });
                hide(false);
            });
        }}
    >
        <MapPin aria-hidden className="size-4" />
        {label}
    </button>
);

/** The part of the map it is about. */
const viewOf = (info: Shown) => {
    const points = "to" in info ? [info.from, info.to] : info.around;
    const [lng, lat] = turf.center(
        turf.points(points.map((p) => [p.lng, p.lat])),
    ).geometry.coordinates;
    const middle = { lat, lng };
    const spread = Math.max(...points.map((p) => metres(middle, p)));
    return {
        ...middle,
        metres:
            "to" in info
                ? Math.max(spread * 2.5, 500)
                : spread + info.km * 1150,
    };
};

/** What the seekers know then: the map, and how many stations still fit. */
export const InfoPreview = ({
    info,
    hide,
}: {
    info: Shown;
    hide: CustomShown;
}) => {
    const colorblind = useStore(colorblindMode);
    const { possible, radius } = usePossible();
    // Stays the same object, as this is drawn anew every second
    const text = JSON.stringify(info);
    const { overlays, view, left } = useMemo(() => {
        const points: Overlay[] = (
            "to" in info ? [info.from] : info.around
        ).map(({ lat, lng }, i) => ({
            type: "point",
            id: `curse-seekers-${i}`,
            kind: "person",
            lat,
            lng,
            label: "Seekers",
            permanent: true,
        }));
        if ("to" in info) {
            points.push({
                type: "point",
                id: "curse-place",
                kind: "place",
                lat: info.to.lat,
                lng: info.to.lng,
                label: info.to.name,
                permanent: true,
            });
        }
        return {
            overlays: [...infoOverlays(info, colorblind), ...points],
            view: viewOf(info),
            left: stationsFitting(info, possible, radius),
        };
    }, [text, colorblind, possible, radius]);

    // On the hider's own map only
    useEffect(() => {
        mapOverlays.setKey("curses", overlays);
        return () => mapOverlays.setKey("curses", undefined);
    }, [overlays]);

    const showOnMap = () => {
        hide(true);
        pickOnMap("Tap the map to go back.", () => hide(false));
        const [west, south, east, north] = turf.bbox(
            turf.circle([view.lng, view.lat], view.metres, {
                units: "meters",
            }),
        );
        leafletMapContext.get()?.fitBounds(
            [
                [south, west],
                [north, east],
            ],
            {
                animate: false,
                paddingTopLeft: [0, 80],
                paddingBottomRight: [0, 80],
            },
        );
    };
    return (
        <figure className="flex flex-col gap-1">
            <PreviewMap
                label="Show it on the big map"
                around={view}
                overlays={overlays}
                onOpen={showOnMap}
            />
            <figcaption className="text-[13px] text-muted-foreground">
                {possible.length > 0 && (
                    <b className="block text-[15px] tabular-nums text-foreground">
                        {left} of {possible.length} stations fit
                    </b>
                )}
                What the seekers know then. It goes on their map by itself.
            </figcaption>
        </figure>
    );
};

/** Redrawing for every step they take would only flicker. */
const SETTLED_M = 100;

const useSettled = (spots: Spot[]) => {
    const kept = useRef(spots);
    if (
        kept.current.length !== spots.length ||
        spots.some((s, i) => metres(s, kept.current[i]) > SETTLED_M)
    ) {
        kept.current = spots;
    }
    return kept.current;
};

/** Hands over what the card tells, without anything new for the same. */
const useInfo = (
    info: MapInfo | null,
    onChange: (info: MapInfo | null) => void,
) => {
    const text = JSON.stringify(info);
    useEffect(() => {
        onChange(info);
    }, [text]);
};

const NOTHING = "Nothing goes on their map.";

/** For a card which needs the seekers far away: they learn that they are. */
export const FarPreview = ({
    far,
    onChange,
    hide,
}: {
    far: [number, number, number];
    onChange: (info: MapInfo | null) => void;
    hide: CustomShown;
}) => {
    useStore(second);
    const { station, spot } = useStore(hider);
    const secret = useStore(hidesLocation);
    const size = useStore(sizeNow);
    const live = groupsAt(useStore(players), gameNow());
    const [tapped, setTapped] = useState<Spot>();
    const at = tapped ? [tapped] : live;
    const need = forSize(far, size);
    const settled = useSettled(at);
    useInfo(at.length ? farInfo(need, at) : null, onChange);
    const me = spot ?? station;
    const tap = (
        <Tap
            label={tapped ? "Tap again" : "Tap where they are"}
            hint="Tap where the seekers are"
            onPick={setTapped}
            hide={hide}
        />
    );
    if (!at.length) {
        return (
            <>
                <p className="text-[15px]">
                    No fresh location of the seekers. Ask them, then tap it.
                    Without it, nothing goes on their map.
                </p>
                {tap}
            </>
        );
    }
    if (!me) return <Note>Choose your station first. {NOTHING}</Note>;
    // On a phone which hides the location, not even this is said
    const untrue = !secret && !holdsFor(farInfo(need, at), me);
    return (
        <>
            {untrue ? (
                <Note>They are nearer than the card asks. {NOTHING}</Note>
            ) : (
                <InfoPreview info={farInfo(need, settled)} hide={hide} />
            )}
            {tapped && tap}
        </>
    );
};

const SHOWN_STATIONS = 8;
/** Nearer than this they are at the station already. */
const AT_STATION_M = 150;

/** For a U-Turn: which station is next, as that is farther from the hiders. */
export const NextStation = ({
    onChange,
    hide,
}: {
    onChange: (info: MapInfo | null) => void;
    hide: CustomShown;
}) => {
    useStore(second);
    const { station, spot } = useStore(hider);
    const secret = useStore(hidesLocation);
    const me = spot ?? station;
    const [wanted, setWanted] = useState<string>();
    const [tapped, setTapped] = useState<Spot>();
    const live = seekersAt(useStore(players), gameNow(), wanted);
    const at = tapped ?? (live && !live.old ? live : null);
    const [settled = null] = useSettled(at ? [at] : []);
    const { stations, possible, radius } = usePossible();
    const [query, setQuery] = useState("");
    const [next, setNext] = useState<Place | null>(null);
    useInfo(at && next ? sideInfo(at, next) : null, onChange);

    const typed = query.trim().toLowerCase();
    const list = useMemo(() => {
        if (!settled || !me) return [];
        return (
            (stations ?? [])
                .map(stationOf)
                .map((s) => ({
                    name: s.name,
                    lat: s.lat,
                    lng: s.lng,
                    away: metres(settled, s),
                    fine: holdsFor(sideInfo(settled, s), me),
                }))
                .filter(
                    (s) =>
                        s.away > AT_STATION_M &&
                        s.name.toLowerCase().includes(typed),
                )
                // Those the card allows first
                .sort(
                    (a, b) =>
                        Number(b.fine) - Number(a.fine) || a.away - b.away,
                )
                .slice(0, SHOWN_STATIONS)
        );
    }, [stations, settled, typed, me?.lat, me?.lng]);

    if (secret) return <PlaceHidden />;
    if (!me) return <Note>Choose your station first. {NOTHING}</Note>;
    const tapSeekers = (
        <Tap
            label="Tap where they are"
            hint="Tap where the seekers are"
            onPick={setTapped}
            hide={hide}
        />
    );
    if (!at || !settled) {
        return (
            <>
                <p className="text-[15px]">
                    {live
                        ? "The seekers' location is old. Ask them, then tap it."
                        : "The seekers share no location. Ask them, then tap it."}{" "}
                    Without it, nothing goes on their map.
                </p>
                {tapSeekers}
            </>
        );
    }
    const choices =
        next && !list.some((s) => s.lat === next.lat && s.lng === next.lng)
            ? [{ ...next, away: metres(settled, next) }, ...list]
            : list;
    const fine = (to: Place) => holdsFor(sideInfo(at, to), me);
    return (
        <>
            <WhichSeeker
                value={tapped ? undefined : live?.clientId}
                onChange={(p) => {
                    setWanted(p.clientId);
                    setTapped(undefined);
                    setNext(null);
                }}
            />
            <p className="text-[15px]">
                <b>Which station is next for them?</b> They learn that it is
                farther from you than they are now.
            </p>
            <input
                type="search"
                className={inputClass}
                aria-label="Name of their next station"
                placeholder="Station"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
            />
            <div
                role="radiogroup"
                aria-label="Next station"
                className="flex max-h-[32dvh] flex-col divide-y divide-border overflow-y-auto pr-3"
            >
                {choices.map((s) => (
                    <label
                        key={`${s.name}${s.lat}`}
                        className="flex min-h-11 shrink-0 cursor-pointer items-center gap-2 py-1.5"
                    >
                        <input
                            type="radio"
                            name="next-station"
                            className="size-5 shrink-0 accent-primary"
                            checked={next?.lat === s.lat && next.lng === s.lng}
                            onChange={() =>
                                setNext({
                                    name: s.name,
                                    lat: s.lat,
                                    lng: s.lng,
                                })
                            }
                        />
                        <span className="min-w-0 flex-1 break-words text-[15px] leading-tight">
                            <b className="font-semibold">{s.name}</b>
                            <span className="block text-[13px] text-muted-foreground">
                                {distanceText(s.away)} from them
                                {!fine(s) && ", not farther from you"}
                            </span>
                        </span>
                        {fine(s) && possible.length > 0 && (
                            <span className="shrink-0 text-right text-[13px] leading-tight text-muted-foreground">
                                <b className="block text-[17px] tabular-nums text-foreground">
                                    {stationsFitting(
                                        sideInfo(settled, s),
                                        possible,
                                        radius,
                                    )}{" "}
                                    of {possible.length}
                                </b>
                                stations fit
                            </span>
                        )}
                    </label>
                ))}
            </div>
            <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1 [&>button]:px-2">
                <Tap
                    label="Tap the station"
                    hint="Tap their next station"
                    onPick={(to) =>
                        setNext({ ...to, name: "the next station" })
                    }
                    hide={hide}
                />
                {tapSeekers}
            </div>
            {!next ? (
                <Note>Without the station, nothing goes on their map.</Note>
            ) : fine(next) ? (
                <InfoPreview info={sideInfo(settled, next)} hide={hide} />
            ) : (
                <Note>
                    That station is not farther from you than they are.{" "}
                    {NOTHING}
                </Note>
            )}
        </>
    );
};

/* Once it is played */

/** In the sheet of the curse: that it is on the map, or a way to undo it. */
export const OnMap = ({ curse, hiding }: { curse: Curse; hiding: boolean }) => {
    const entries = useStore(questions).filter(
        (q) => (q.data as { curse?: string }).curse === curse.id,
    );
    const [asking, setAsking] = useState(false);
    const [entry] = entries;
    if (!curse.info && !curse.shot) return null;
    return (
        <>
            {asking ? (
                <p role="alert" className="text-[15px] font-semibold">
                    Take the curse back? It leaves their map too.
                </p>
            ) : (
                entry && (
                    <p className="text-[15px]">
                        <b>On {hiding ? "their" : "your"} map:</b>{" "}
                        {infoText(entry, hiding)}.
                    </p>
                )
            )}
            {hiding && (
                <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                    {asking && (
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => setAsking(false)}
                        >
                            Back
                        </button>
                    )}
                    <button
                        type="button"
                        className={asking ? primaryClass : actionClass}
                        onClick={() =>
                            asking ? takeBack(curse.id) : setAsking(true)
                        }
                    >
                        {asking ? "Yes, take it back" : "Played by mistake?"}
                    </button>
                </div>
            )}
        </>
    );
};

/** Its entry among the questions: no number, only to hide and show. */
export const InfoCard = ({ question }: { question: Question }) => {
    const hiding = useStore(hider).enabled;
    const root = useRef<HTMLElement>(null);
    const [open, setOpen] = useState(false);
    const [marked, setMarked] = useState(false);
    const { key } = question;
    const hidden = !!question.data.hidden;
    const title = curseTitle(question);
    const failed = useStore(questionStatus)[key]?.state === "error";

    // Its pin was tapped
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout>;
        const react = (focused: number | null) => {
            clearTimeout(timer);
            setMarked(false);
            if (focused !== key) return;
            // The panel is set right after the question
            timer = setTimeout(() => {
                if (panel.get() === "map") return;
                setMarked(true);
                root.current?.scrollIntoView({ block: "nearest" });
                timer = setTimeout(() => setMarked(false), 1600);
            });
        };
        react(focusedQuestion.get());
        const stop = focusedQuestion.listen(react);
        return () => {
            stop();
            clearTimeout(timer);
        };
    }, [key]);

    return (
        <section
            ref={root}
            className={cn(
                "relative mx-2 my-1 scroll-mt-2 rounded-md border border-border bg-card text-left text-foreground",
                marked && "ring-2 ring-ring",
            )}
        >
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className="flex min-h-11 w-full items-center gap-2 px-2 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
                <CurseBadge className="mx-1.5" />
                <span className="min-w-0 flex-1 break-words">
                    <span className="block text-[13px] font-semibold">
                        {title}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                        {infoText(question, hiding)}
                        {hidden && " · Hidden"}
                        {failed && " · Not on the map yet"}
                    </span>
                </span>
                <ChevronDown
                    aria-hidden
                    className={cn("size-5 shrink-0", open && "rotate-180")}
                />
            </button>
            {failed && !hidden && (
                <div className="flex px-2 pb-2">
                    <button
                        type="button"
                        className={cn(BUTTON, "flex-1")}
                        onClick={() => retryQuestion(key)}
                    >
                        Try again
                    </button>
                </div>
            )}
            {open && (
                <div className="flex gap-2 px-2 pb-2 [&>button]:min-w-0 [&>button]:flex-1">
                    <button
                        type="button"
                        className={BUTTON}
                        disabled={hidden}
                        onClick={() => showQuestion(key, "map")}
                    >
                        <MapPin aria-hidden className="size-4" />
                        See on map
                    </button>
                    <button
                        type="button"
                        aria-pressed={hidden}
                        className={BUTTON}
                        onClick={() =>
                            updateQuestionData(key, { hidden: !hidden })
                        }
                    >
                        {hidden ? (
                            <Eye aria-hidden className="size-4" />
                        ) : (
                            <EyeOff aria-hidden className="size-4" />
                        )}
                        {hidden ? "Show" : "Hide"}
                    </button>
                </div>
            )}
        </section>
    );
};
