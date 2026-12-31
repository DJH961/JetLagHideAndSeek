/** Where the seekers have to go on from: the start, or before a rest. */
import { useStore } from "@nanostores/react";
import { atom } from "nanostores";
import { useEffect, useState } from "react";
import { toast } from "react-toastify";

import { sideBySide } from "@/components/flow/Screen";
import { GoogleMapsLink } from "@/components/GoogleMapsLink";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { Check, MapPin } from "@/components/icons";
import { Note, Sheet } from "@/components/share/parts";
import { panel } from "@/lib/appearance";
import { formatDistance } from "@/lib/edition";
import { gameClock, gameNow, second } from "@/lib/game/ledger";
import { phaseOf } from "@/lib/game/model";
import {
    currentMoment,
    type Moment,
    NEAR_M,
    placesNow,
    savedPlaces,
    savePlaceHere,
} from "@/lib/game/places";
import { timeText } from "@/lib/game/rests";
import { gps, noGps } from "@/lib/gps";
import { hider } from "@/lib/hider";
import { players } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { RANK } from "@/lib/topItems";
import { cn } from "@/lib/utils";

import { Line, lineAction } from "./Line";
import { Top } from "./Top";

const away = (metres: number, there: boolean) =>
    there
        ? "there"
        : metres <= NEAR_M
          ? "close, GPS not exact enough"
          : `${formatDistance({ value: Math.round(metres / 10) * 10, unit: "meters" })} away`;

const usePlaces = () => {
    useStore(second);
    const moment = useStore(currentMoment);
    const saved = useStore(savedPlaces);
    const list = useStore(players);
    return {
        moment,
        places: moment ? placesNow(moment, saved, list, gameNow()) : [],
    };
};

const Places = ({
    moment,
    onClose,
}: {
    moment: Moment;
    onClose: () => void;
}) => {
    const { places } = usePlaces();
    const seeking = !useStore(hider).enabled;
    const [busy, setBusy] = useState(false);
    const start = moment.what === "start";
    const saveHere = () => {
        setBusy(true);
        gps()?.getCurrentPosition(
            ({ coords }) => {
                savePlaceHere(moment.at, {
                    lat: coords.latitude,
                    lng: coords.longitude,
                });
                setBusy(false);
            },
            (error) => {
                toast.error(
                    noGps.get()
                        ? error.message
                        : "Your location was not found. Try again.",
                );
                setBusy(false);
            },
            { enableHighAccuracy: true, timeout: 20_000 },
        );
    };
    return (
        <Sheet
            label={start ? "Start place" : "Where to go on"}
            onDismiss={onClose}
        >
            <h2 className="text-[17px] font-semibold">
                {start ? "Start place" : "Where to go on"}
            </h2>
            <Note>
                {start
                    ? "The seekers have to be back here before they start."
                    : "Everybody goes on from where they were when the game stopped."}
            </Note>
            {places.map(({ place, metres, there }) => (
                <div
                    key={place.clientId}
                    className="flex min-h-12 items-center gap-2"
                >
                    <p className="min-w-0 flex-1 break-words text-[15px]">
                        <span className="font-semibold">
                            {place.name || "Seeker"}
                        </span>
                        <span className="block text-[13px] text-muted-foreground">
                            {timeText(place.at)}
                            {metres !== null && `, now ${away(metres, there)}`}
                        </span>
                    </p>
                    <GoogleMapsLink
                        at={place}
                        route
                        name={place.name || "Seeker"}
                    />
                </div>
            ))}
            {!places.length && (
                <Note>Nothing saved, as no seeker shared a location then.</Note>
            )}
            <div className={sideBySide}>
                {seeking && (
                    <button
                        type="button"
                        className={cn(actionClass, "text-[13px]")}
                        disabled={busy}
                        onClick={saveHere}
                    >
                        {busy ? "Looking…" : "Save where I am"}
                    </button>
                )}
                <button
                    type="button"
                    className={primaryClass}
                    onClick={() => {
                        onClose();
                        panel.set("map");
                    }}
                >
                    See the map
                </button>
            </div>
        </Sheet>
    );
};

/** Moments which are settled on this phone: back there, or put away. */
const settled = atom<number[]>([]);
const settle = (at: number) =>
    !settled.get().includes(at) && settled.set([...settled.get(), at]);

export const SpotBar = () => {
    const { moment, places } = usePlaces();
    const inRoom = !!useStore(room);
    const clock = useStore(gameClock);
    const seeking = !useStore(hider).enabled;
    const me = useStore(room)?.clientId;
    const done = useStore(settled);
    const [open, setOpen] = useState(false);
    const mine = places.find((p) => p.place.clientId === me) ?? places[0];
    const metres = mine?.place.clientId === me ? (mine?.metres ?? null) : null;
    const there = metres !== null && mine.there;
    // During the hiding time or a rest they may still walk off
    const going =
        !!moment &&
        (moment.what === "rest"
            ? moment.until !== null
            : phaseOf(clock, gameNow()) === "seeking");
    useEffect(() => {
        if (going && there) settle(moment.at);
    }, [going, there, moment]);
    if (!inRoom || !moment || (!open && done.includes(moment.at))) return null;
    // By hand a rest's place can be saved while it lasts, not afterwards
    if (!places.length && (!seeking || (moment.what === "rest" && going))) {
        return null;
    }
    const start = moment.what === "start";
    const name = start ? "Start place" : "Your place";
    const text = !places.length
        ? `${name} is not saved`
        : !seeking
          ? start
              ? "Seekers start from here"
              : "Seekers go on from here"
          : metres === null
            ? `${name} is saved`
            : there
              ? `You are at ${start ? "the start place" : "your place"}`
              : `${name}: ${away(metres, there)}`;
    const Icon = there ? Check : MapPin;
    return (
        <>
            <Top
                id="start"
                rank={RANK.start}
                Icon={Icon}
                text={text.replace(" from here", " here")}
                quiet={!seeking || there}
                about={[`${moment.at}`]}
                onTap={() => setOpen(true)}
            />
            <Line
                id="start"
                Icon={Icon}
                title={text}
                detail={
                    seeking && !there && !!places.length
                        ? start
                            ? "Be back there before you start"
                            : "Go on from there"
                        : undefined
                }
                onTap={() => setOpen(true)}
                action={
                    places.length === 0 ? (
                        <button
                            type="button"
                            className={lineAction}
                            onClick={() => setOpen(true)}
                        >
                            Save it
                        </button>
                    ) : (
                        going && (
                            <button
                                type="button"
                                className={lineAction}
                                onClick={() => settle(moment.at)}
                            >
                                Hide
                            </button>
                        )
                    )
                }
            />
            {open && <Places moment={moment} onClose={() => setOpen(false)} />}
        </>
    );
};
