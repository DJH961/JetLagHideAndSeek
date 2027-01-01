import { useStore } from "@nanostores/react";
import { useState } from "react";

import { actionClass, primaryClass } from "@/components/hider/styles";
import { MapIcon, RotateCcw, Trash2 } from "@/components/icons";
import { Sheet } from "@/components/share/parts";
import { Row, Rows } from "@/components/tabs/parts";
import { dropAreaChange } from "@/lib/areaChange";
import { readyPackOf } from "@/lib/areas";
import { mapGeoJSON, polyGeoJSON, questions } from "@/lib/context";
import { resetEverything, resetGames } from "@/lib/game/flow";
import { isLocked } from "@/lib/game/ledger";
import { clearQuestions } from "@/lib/game/requests";
import { stationsForArea } from "@/lib/readyArea";
import { applyStations } from "@/lib/share/mapState";
import { turnOffNotifications } from "@/lib/share/notify";
import { room } from "@/lib/share/roomSession";
import { forgetAll, tidyUp } from "@/lib/tidy";
import { CacheType, clearCache } from "@/maps/api";

type Kind = "games" | "all";

const Confirm = ({ kind, onClose }: { kind: Kind; onClose: () => void }) => {
    const inRoom = !!useStore(room);
    const games = kind === "games";
    const title = games ? "Reset games" : "Reset everything";
    return (
        <Sheet label={title} onDismiss={onClose}>
            <h2 className="text-[17px] font-semibold">
                {title}
                {games && inRoom ? " for everyone?" : "?"}
            </h2>
            <p className="text-[15px]">
                <strong>Goes: </strong>
                {games
                    ? "questions, clock, results, curses, agreements, and on this phone the photos and map data of other areas."
                    : "games and results, game area, stations, house rules, settings and everything saved on this phone."}
            </p>
            <p className="text-[15px]">
                <strong>Stays: </strong>
                {games
                    ? "area, stations, house rules, settings and players."
                    : inRoom
                      ? "the room for the others. You leave it."
                      : "nothing. The app opens as on the first day."}
            </p>
            <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                <button type="button" className={actionClass} onClick={onClose}>
                    Cancel
                </button>
                <button
                    type="button"
                    className={primaryClass}
                    onClick={() => {
                        onClose();
                        if (games) {
                            resetGames();
                            void tidyUp();
                            return;
                        }
                        turnOffNotifications();
                        resetEverything(() => {
                            const again = () =>
                                window.location.replace(
                                    window.location.pathname,
                                );
                            // Not held up by a phone which cannot delete
                            setTimeout(again, 3000);
                            void forgetAll().finally(again);
                        });
                    }}
                >
                    {title}
                </button>
            </div>
        </Sheet>
    );
};

/** Drafts, a drawn area and the saved border go; the area then loads anew. */
const clearMap = () => {
    // It would bring back the places under a drawn area
    if (isLocked.get()) return;
    const drawn = polyGeoJSON.get();
    // Only a drawing goes: a ready-made area loads anew like any other
    if (drawn && !readyPackOf(drawn)) {
        const stations = stationsForArea(drawn, null);
        polyGeoJSON.set(null);
        if (stations) applyStations(stations);
    }
    dropAreaChange();
    mapGeoJSON.set(null);
    clearQuestions();
    clearCache(CacheType.ZONE_CACHE);
};

const ConfirmMap = ({ onClose }: { onClose: () => void }) => {
    const inRoom = !!useStore(room);
    const count = useStore(questions).length;
    const drawn = useStore(polyGeoJSON);
    const lost = [
        count > 0 &&
            (inRoom
                ? "your drafts"
                : `${count} question${count === 1 ? "" : "s"}`),
        drawn && !readyPackOf(drawn) && "the drawn area",
        "the saved map of the game area",
    ].filter(Boolean);
    return (
        <Sheet label="Clear the map" onDismiss={onClose}>
            <h2 className="text-[17px] font-semibold">Clear the map?</h2>
            <p className="text-[15px]">
                <strong>Goes: </strong>
                {lost.join(", ")}.
            </p>
            <p className="text-[15px]">
                <strong>Then: </strong>
                the area loads again, which can take minutes when the map
                servers are slow.
            </p>
            <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                <button type="button" className={actionClass} onClick={onClose}>
                    Cancel
                </button>
                <button
                    type="button"
                    className={primaryClass}
                    onClick={() => {
                        onClose();
                        clearMap();
                    }}
                >
                    Clear the map
                </button>
            </div>
        </Sheet>
    );
};

/** The page "Reset". Each one asks again. */
export const Resets = () => {
    const inRoom = !!useStore(room);
    const locked = useStore(isLocked);
    const [asking, setAsking] = useState<Kind | "map" | null>(null);
    return (
        <>
            <Rows>
                <Row
                    icon={MapIcon}
                    title="Clear the map"
                    hint={
                        locked
                            ? "Not during a game: it could change the area"
                            : inRoom
                              ? "Your drafts go, and the area loads again"
                              : "Questions go, and the area loads again"
                    }
                    onClick={locked ? undefined : () => setAsking("map")}
                />
                <Row
                    icon={RotateCcw}
                    title="Reset games"
                    hint={
                        inRoom
                            ? "Questions, clock and results go, for everyone in the room"
                            : "Questions, clock and results go"
                    }
                    onClick={() => setAsking("games")}
                />
                <Row
                    icon={Trash2}
                    title="Reset everything"
                    hint="All that is saved on this phone goes"
                    onClick={() => setAsking("all")}
                />
            </Rows>
            <p className="px-4 text-[13px] text-muted-foreground">
                You are asked again before anything goes.
            </p>
            {asking === "map" && <ConfirmMap onClose={() => setAsking(null)} />}
            {asking && asking !== "map" && (
                <Confirm kind={asking} onClose={() => setAsking(null)} />
            )}
        </>
    );
};
