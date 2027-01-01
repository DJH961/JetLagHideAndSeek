/** Curse of the Long Shot: the circle, the guess, the verdict and the freeze. */
import { useStore } from "@nanostores/react";
import { useEffect, useState } from "react";

import { distanceText } from "@/components/EndgameBanner";
import {
    actionClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import {
    pickOnMap,
    stationOf,
    useStationList,
} from "@/components/hider/useStationList";
import { MapPin } from "@/components/icons";
import { Note } from "@/components/share/parts";
import { trainStations } from "@/lib/context";
import { metres } from "@/lib/game/cursePlace";
import { gameNow, second, sizeNow } from "@/lib/game/ledger";
import {
    FREEZE_MINUTES,
    giveVerdict,
    GUESS_MINUTES,
    guessUntil,
    sendGuess,
    SHOT_KM,
    shotState,
} from "@/lib/game/longShot";
import { type Curse, formatClock, type LongShot } from "@/lib/game/model";
import { seekerGroups, seekersAt } from "@/lib/game/travelAgent";
import { hider, hidesLocation } from "@/lib/hider";
import { players } from "@/lib/share/gameRoom";
import { cn } from "@/lib/utils";

import { InfoPreview } from "./MapInfo";
import { type CustomShown, PlaceHidden, WhichSeeker } from "./parts";

/* For the hiders, before playing it */

/** What is sent along: the circle only if the hiders are surely inside. */
export const LongShotCast = ({
    onChange,
    hide,
}: {
    onChange: (shot: LongShot) => void;
    hide: CustomShown;
}) => {
    const { station } = useStore(hider);
    const secret = useStore(hidesLocation);
    const list = useStore(players);
    const size = useStore(sizeNow);
    useStore(second);
    const [wanted, setWanted] = useState<string>();
    const km = SHOT_KM[size];
    // Apart: until one is chosen, somebody for whom it is allowed
    const allowed = station
        ? seekerGroups(list, gameNow()).find(
              (p) => metres(p.location!, station) <= km * 1000,
          )
        : undefined;
    const live = seekersAt(list, gameNow(), wanted ?? allowed?.clientId);
    const [tapped, setTapped] = useState<{ lat: number; lng: number }>();
    const guess = GUESS_MINUTES;
    const freeze = FREEZE_MINUTES[size];
    const at = tapped ?? (live && !live.old ? live : null);
    const away = at && station ? metres(at, station) : null;
    const inside = away !== null && away <= km * 1000;
    const ready = !secret && !!at && inside;
    const place = at && `${at.lat.toFixed(5)},${at.lng.toFixed(5)}`;
    useEffect(() => {
        onChange({
            ...(ready && {
                lat: +at.lat.toFixed(5),
                lng: +at.lng.toFixed(5),
            }),
            km,
            guessMinutes: guess,
            freezeMinutes: freeze,
        });
    }, [ready, place, km, guess, freeze]);
    if (secret) return <PlaceHidden />;
    return (
        <>
            <WhichSeeker
                value={tapped ? undefined : live?.clientId}
                onChange={(p) => {
                    setWanted(p.clientId);
                    setTapped(undefined);
                }}
            />
            <p className="text-[15px] font-semibold">
                {km} km circle, {guess} min to guess, frozen for {freeze} min
            </p>
            <p role="status" className="text-[15px] font-semibold">
                {!station
                    ? "Choose your station first."
                    : away === null
                      ? live
                          ? "The seekers' location is old. Ask them, then tap it."
                          : "The seekers share no location. Ask them, then tap it."
                      : inside
                        ? `Allowed: your station is ${distanceText(away)} from ${tapped ? "that point" : live!.name}.`
                        : `Too far: your station is ${distanceText(away)} from ${tapped ? "that point" : live!.name}.`}
            </p>
            {!ready && (
                <Note>
                    You can still send it, without the circle on their map.
                </Note>
            )}
            <button
                type="button"
                className={cn(actionClass, "self-start")}
                onClick={() => {
                    hide(true);
                    pickOnMap("Tap where the seekers are", (lat, lng) => {
                        setTapped({ lat, lng });
                        hide(false);
                    });
                }}
            >
                <MapPin aria-hidden className="size-4" />
                {tapped ? "Tap again" : "Tap where they are"}
            </button>
            {ready && (
                <InfoPreview
                    info={{
                        km,
                        around: [{ lat: at.lat, lng: at.lng }],
                        within: true,
                    }}
                    hide={hide}
                />
            )}
        </>
    );
};

/* While it lasts */

/** Large, as nothing else counts while it runs. Of its own on any ground. */
export const ShotTimer = ({ curse }: { curse: Curse }) => {
    const now = useStore(second) || gameNow();
    const until = guessUntil(curse);
    return (
        <p role="timer" className="w-full text-center tabular-nums">
            <span className="block text-[64px] font-bold leading-none">
                {Number.isFinite(until)
                    ? formatClock(Math.max(0, until - now))
                    : "Paused"}
            </span>
            <span className="text-[15px] font-semibold">to guess</span>
        </p>
    );
};

export const Guess = ({ curse }: { curse: Curse }) => {
    const { stations, error, reload } = useStationList();
    // Those left by the answers, if the map has worked them out
    const left = useStore(trainStations);
    const [query, setQuery] = useState("");
    const [all, setAll] = useState(false);
    const [chosen, setChosen] = useState<ReturnType<typeof stationOf>>();
    const shot = curse.shot!;
    const possible = new Set(left.map((s) => s.properties.properties.id));
    const known = (stations ?? []).map(stationOf);
    const { lat, lng, km } = shot;
    const circle = lat !== undefined && lng !== undefined ? { lat, lng } : null;
    const inCircle = circle
        ? known.filter((s) => metres(circle, s) <= km * 1000)
        : known;
    const fitting = inCircle.filter((s) => possible.has(s.id));
    const narrowed = fitting.length > 0 && fitting.length < inCircle.length;
    const wanted = query.trim().toLowerCase();
    const list = (all || !narrowed ? inCircle : fitting)
        .filter((s) => s.name.toLowerCase().includes(wanted))
        .sort((a, b) => a.name.localeCompare(b.name));

    if (chosen) {
        return (
            <>
                <p className="text-[17px] font-semibold">
                    Guess {chosen.name}? You have one guess.
                </p>
                <div className="flex gap-2 [&>button]:flex-1">
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => setChosen(undefined)}
                    >
                        Back
                    </button>
                    <button
                        type="button"
                        className={primaryClass}
                        onClick={() => sendGuess(curse.id, chosen)}
                    >
                        Send the guess
                    </button>
                </div>
            </>
        );
    }
    return (
        <>
            <input
                type="search"
                className={inputClass}
                aria-label="Name of the station"
                placeholder="Station"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
            />
            {error ? (
                <button type="button" className={actionClass} onClick={reload}>
                    Stations did not load. Try again
                </button>
            ) : (
                !stations && <Note>Loading stations…</Note>
            )}
            {narrowed && (
                <button
                    type="button"
                    aria-expanded={all}
                    className="min-h-11 self-start text-left text-[13px] underline"
                    onClick={() => setAll(!all)}
                >
                    {all
                        ? `Only the ${fitting.length} still possible`
                        : `${fitting.length} still possible. Show all ${inCircle.length}${circle ? " in the circle" : ""}`}
                </button>
            )}
            <ul className="flex max-h-[32dvh] flex-col divide-y divide-border overflow-y-auto">
                {list.map((station) => (
                    <li key={station.id} className="flex">
                        <button
                            type="button"
                            className="min-h-11 min-w-0 flex-1 truncate text-left text-[15px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                            onClick={() => setChosen(station)}
                        >
                            {station.name}
                        </button>
                    </li>
                ))}
            </ul>
        </>
    );
};

export const LongShotStatus = ({
    curse,
    hiding,
}: {
    curse: Curse;
    hiding: boolean;
}) => {
    const now = useStore(second) || gameNow();
    const { station } = useStore(hider);
    const { guess, verdict, freezeMinutes } = curse.shot!;
    const state = shotState(curse, now);
    if (state === "guessing") {
        return (
            <>
                <ShotTimer curse={curse} />
                {hiding ? (
                    <Note>
                        Your phone judges the guess by itself while the app is
                        open.
                    </Note>
                ) : (
                    <Guess curse={curse} />
                )}
            </>
        );
    }
    if (state === "checking") {
        return (
            <>
                <p role="status" className="text-[17px] font-semibold">
                    Guess: {guess!.name}
                </p>
                {hiding ? (
                    <>
                        {!station && <Note>You have chosen no station.</Note>}
                        <div className="flex gap-2 [&>button]:flex-1">
                            <button
                                type="button"
                                className={actionClass}
                                onClick={() => giveVerdict(curse.id, "wrong")}
                            >
                                Wrong
                            </button>
                            <button
                                type="button"
                                className={actionClass}
                                onClick={() => giveVerdict(curse.id, "right")}
                            >
                                Right
                            </button>
                        </div>
                    </>
                ) : (
                    <Note>Waiting for the hiders&apos; phone</Note>
                )}
            </>
        );
    }
    return state === "frozen" ? (
        <p role="status" className="text-[17px] font-semibold">
            {verdict === "wrong"
                ? `${guess!.name} is wrong. `
                : "No guess in time. "}
            {hiding ? "They are" : "You are"} frozen for {freezeMinutes} min.
            {!hiding &&
                verdict === "wrong" &&
                " The station is out on your map."}
        </p>
    ) : null;
};
