/**
 * The hider's own zone, answer by answer. What an answer counted from is only
 * shown, as it was given already.
 */
import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import { atom } from "nanostores";
import { useEffect } from "react";

import { PatternFill } from "@/components/PatternFill";
import { Row, Rows } from "@/components/tabs/parts";
import { colorblindMode } from "@/lib/appearance";
import { hidingRadiusUnits, questions } from "@/lib/context";
import { hider, type HiderBasis, runningEndgame } from "@/lib/hider";
import { type PinColor, pinStyle } from "@/lib/questionStyle";
import {
    areaText,
    percentText,
    type SearchResult,
    searchState,
    showMyZone,
    stationSearch,
    stopSearch,
    zoneAnswer,
    zoneFit,
    zoneLeft,
} from "@/lib/searchStation";
import { cn } from "@/lib/utils";
import { zoneRadius } from "@/lib/zoneRadius";

import { PlaceMark } from "./PlaceMark";
import { actionClass } from "./styles";
import { Warning } from "./Warning";

/** Stays readable after "Whole map", until anything of it changes. */
const kept = atom<{ found: SearchResult; of: unknown[] } | null>(null);

/** What the answers leave of the zone, and whether the map shows it now. */
export const useMyZone = () => {
    const viewing = !!useStore(stationSearch)?.hider;
    const shown = useStore(searchState);
    const last = useStore(kept);
    const of = [
        useStore(hider).station?.id,
        useStore(questions),
        useStore(zoneRadius),
        useStore(hidingRadiusUnits),
    ];
    const now = viewing && shown?.state === "ready" ? shown : null;
    useEffect(() => {
        if (now) kept.set({ found: now, of });
    }, [now]);
    const found =
        now ??
        (!viewing && last?.of.every((x, i) => x === of[i]) ? last.found : null);
    return {
        found,
        viewing,
        error: viewing && shown?.state === "error" ? shown.message : null,
    };
};

/** The pages about the zone bring the map to it, and back again. */
export const useZoneOnMap = () => {
    useEffect(() => {
        // Around the panel, once that has its size
        const timer = setTimeout(() => zoneFit.set(zoneFit.get() + 1), 250);
        const mine = !stationSearch.get()?.hider;
        if (mine) showMyZone();
        return () => {
            clearTimeout(timer);
            // The endgame keeps the map there by itself
            if (
                mine &&
                stationSearch.get()?.hider &&
                !runningEndgame(hider.get())
            )
                stopSearch();
        };
    }, []);
};

/** Whether the hider's spot is in what is left. */
export const spotIn = (found: SearchResult) => {
    const { spot } = hider.get();
    return (
        spot &&
        turf.booleanPointInPolygon([spot.lng, spot.lat], found.remaining)
    );
};

const Number = ({ number, color }: { number: number; color: PinColor }) => {
    const { fill, ink, pattern } = pinStyle(color, useStore(colorblindMode));
    return (
        <span
            className="relative inline-flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-white text-[13px] font-semibold tabular-nums shadow-[0_0_0_1px_hsl(var(--input))]"
            style={{ backgroundColor: fill, color: ink }}
        >
            <PatternFill pattern={pattern} ink={ink} opacity={0.3} />
            <span className="relative">{number || ""}</span>
        </span>
    );
};

/** The marker of the map and the word. Only to look at. */
const From = ({ basis }: { basis: HiderBasis }) => (
    <span className="flex w-24 items-center gap-2 text-left text-[15px] font-semibold text-foreground">
        <PlaceMark of={basis} />
        {basis === "spot" ? "Spot" : "Station"}
    </span>
);

const cutText = (share: number) =>
    share < 0.005 ? "cuts nothing here" : `cuts ${percentText(share)}`;

export const MyZone = () => {
    useZoneOnMap();
    useEffect(() => () => zoneAnswer.set(null), []);
    const { found, viewing, error } = useMyZone();
    const key = useStore(zoneAnswer);
    const list = useStore(questions);
    // The spot moves while this is open
    const { spot } = useStore(hider);
    const left = found && zoneLeft(found, key);
    const alone = left?.row;
    const inside = found && spotIn(found);

    return (
        <>
            <div className="flex items-center gap-3 px-4">
                <div className="min-w-0 flex-1 leading-tight" role="status">
                    <p className="text-[19px] font-semibold tabular-nums">
                        {left
                            ? `${percentText(left.share)} left`
                            : error
                              ? "Could not work this out"
                              : viewing
                                ? "Working out the zone…"
                                : "Your zone"}
                    </p>
                    <p className="break-words text-[13px] tabular-nums">
                        {!left
                            ? error
                            : alone
                              ? alone.number
                                  ? `With question ${alone.number} alone`
                                  : "With this answer alone"
                              : `${areaText(left.squareMetres)}, ${
                                    !spot
                                        ? "your spot is not set"
                                        : inside
                                          ? "your spot is in it"
                                          : "your spot is not in it"
                                }`}
                    </p>
                </div>
                <button
                    type="button"
                    className={cn(actionClass, "shrink-0")}
                    onClick={
                        alone
                            ? () => zoneAnswer.set(null)
                            : viewing
                              ? stopSearch
                              : showMyZone
                    }
                >
                    {alone ? "All answers" : viewing ? "Whole map" : "My zone"}
                </button>
            </div>
            {found && (
                <>
                    <div className="mx-2 flex flex-col gap-1 empty:hidden">
                        {[...found.problems, ...found.notices].map((text) => (
                            <Warning key={text}>{text}</Warning>
                        ))}
                    </div>
                    {found.rows.length === 0 ? (
                        <p className="px-4 text-[13px] text-muted-foreground">
                            No answers yet. Nothing is cut.
                        </p>
                    ) : (
                        <div>
                            <div className="flex items-end gap-2 px-4 pb-1 text-[13px] text-muted-foreground">
                                <span className="flex-1">
                                    Tap an answer to see it alone
                                </span>
                                <span className="w-24 shrink-0">
                                    Answered from
                                </span>
                            </div>
                            <Rows label="Answers">
                                {found.rows.map((row) => {
                                    const q = list.find(
                                        (x) => x.key === row.key,
                                    );
                                    const cuts =
                                        1 - zoneLeft(found, row.key).share;
                                    const chosen = row.key === key;
                                    return (
                                        <Row
                                            key={row.key}
                                            strong
                                            arrow={null}
                                            selected={chosen}
                                            lead={
                                                q && (
                                                    <Number
                                                        number={row.number}
                                                        color={
                                                            q.id ===
                                                            "thermometer"
                                                                ? q.data.colorA
                                                                : q.data.color
                                                        }
                                                    />
                                                )
                                            }
                                            title={row.text}
                                            hint={
                                                row.problem
                                                    ? "does not fit"
                                                    : cutText(cuts)
                                            }
                                            value={<From basis={row.basis} />}
                                            onClick={() => {
                                                if (!viewing) showMyZone();
                                                zoneAnswer.set(
                                                    chosen ? null : row.key,
                                                );
                                            }}
                                        />
                                    );
                                })}
                            </Rows>
                        </div>
                    )}
                </>
            )}
        </>
    );
};
