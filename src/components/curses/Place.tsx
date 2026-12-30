/** For seekers: how far they are with a curse about where they are. */
import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import { useEffect, useState } from "react";

import { askOrExplain } from "@/components/game/AskSheet";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { currentPosition } from "@/components/hider/useStationList";
import { Note, Sheet } from "@/components/share/parts";
import { formatDistance } from "@/lib/edition";
import {
    checkPlace,
    closedAsk,
    closedCircles,
    progressOf,
    rewindTarget,
} from "@/lib/game/cursePlace";
import { lift } from "@/lib/game/curses";
import { raiseFlag } from "@/lib/game/flags";
import { second } from "@/lib/game/ledger";
import type { Curse } from "@/lib/game/model";
import { hider } from "@/lib/hider";
import { mapOverlays, type Overlay } from "@/lib/mapOverlays";

const text = (metres: number) =>
    formatDistance({ value: metres / 1000, unit: "kilometers" });

export const PlaceStatus = ({ curse }: { curse: Curse }) => {
    useStore(second);
    const [problem, setProblem] = useState<string | null>(null);
    const progress = progressOf(curse);
    if (!progress) return null;
    const rewind = curse.card === "rewind";
    const check = async () => {
        setProblem(null);
        try {
            checkPlace(await currentPosition());
        } catch (e) {
            setProblem((e as Error).message);
        }
    };
    return (
        <>
            <p role="status" className="text-2xl font-bold tabular-nums">
                {progress.now === null
                    ? "Position unknown"
                    : rewind
                      ? `${text(progress.now)} to go back`
                      : `${text(progress.now)} of ${text(progress.need)}`}
            </p>
            {rewind && <Note>The place is marked on your map.</Note>}
            {problem && <Note>{problem}</Note>}
            {curse.blocks && (
                <div className="flex gap-2 [&>button]:flex-1">
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => void check()}
                    >
                        Check position
                    </button>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => {
                            lift(curse.id);
                            raiseFlag(`ended-${curse.id}`, {
                                title: `Asked before the curse was done: ${curse.name}`,
                            });
                        }}
                    >
                        Ask anyway
                    </button>
                </div>
            )}
        </>
    );
};

const overlaysOf = (curses: Curse[]): Overlay[] => [
    ...closedCircles().map(
        ({ id, center, radius }): Overlay => ({
            type: "area",
            id,
            area: turf.circle([center.lng, center.lat], radius, {
                units: "meters",
                steps: 48,
            }),
            fill: "#4B2E83",
            fillOpacity: 0.15,
            stroke: "#4B2E83",
            dashed: true,
            label: "No asking",
        }),
    ),
    ...curses.flatMap(({ id, place }): Overlay[] =>
        place
            ? [
                  {
                      type: "point",
                      kind: "place",
                      id: `holiday-${id}`,
                      lat: place.lat,
                      lng: place.lng,
                      label: `Holiday: ${place.name}`,
                      permanent: true,
                  },
              ]
            : [],
    ),
    ...curses.flatMap((curse): Overlay[] => {
        const target = curse.card === "rewind" && rewindTarget(curse);
        return target
            ? [
                  {
                      type: "point",
                      kind: "place",
                      id: `rewind-${curse.id}`,
                      ...target,
                      label: "Ask from here",
                      permanent: true,
                  },
              ]
            : [];
    }),
];

/** Watches the position and draws on the seekers' map. */
export const PlaceWatch = ({ curses }: { curses: Curse[] }) => {
    const hiding = useStore(hider).enabled;
    const now = useStore(second);
    const waiting = useStore(closedAsk);
    const drawn = useState({ last: "" })[0];

    useEffect(() => {
        if (!hiding) checkPlace();
        const next = hiding ? [] : overlaysOf(curses);
        const key = next.map((o) => o.id).join();
        if (key === drawn.last) return;
        drawn.last = key;
        mapOverlays.setKey("curses", next.length ? next : undefined);
    }, [now, hiding, curses.map((c) => c.id).join()]);

    if (!waiting) return null;
    const close = () => closedAsk.set(null);
    return (
        <Sheet label="No asking here" onDismiss={close}>
            <h2 className="text-[17px] font-semibold">No asking here</h2>
            <p className="text-[15px]">
                You are inside a circle of the Plagued Word.
            </p>
            <div className="flex gap-2 [&>button]:flex-1">
                <button type="button" className={actionClass} onClick={close}>
                    Cancel
                </button>
                <button
                    type="button"
                    className={primaryClass}
                    onClick={() => {
                        close();
                        askOrExplain(waiting, true);
                        raiseFlag(`circle-${waiting.key}`, {
                            title: "Asked inside a closed circle",
                            detail: "Plagued Word",
                        });
                    }}
                >
                    Ask anyway
                </button>
            </div>
        </Sheet>
    );
};
