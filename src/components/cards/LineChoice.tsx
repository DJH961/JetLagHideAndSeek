import { useStore } from "@nanostores/react";
import { useMemo } from "react";

import { useLines } from "@/components/hider/useLines";
import { nearestStation } from "@/components/hider/useStationList";
import { LineBadge } from "@/components/LineBadge";
import { showColourWords } from "@/lib/appearance";
import { colourName } from "@/lib/colourName";
import { allStops } from "@/maps/geo-utils";
import {
    type Line,
    lineFor,
    linesAt,
    lineText,
    transportsAt,
} from "@/maps/lines";

import { BUTTON } from "./shared";

/** The colour of a line as a word, for those who chose to read it. */
export const LineWord = ({ id }: { id: string }) =>
    useStore(showColourWords) && <LineWordOf id={id} />;

const LineWordOf = ({ id }: { id: string }) => {
    const { lines } = useLines();
    const word = colourName(lines?.find((x) => x.id === id)?.color);
    return word && <span className="font-normal"> ({word})</span>;
};

/** Which line the seekers are on: the ones at the pin first. */
export const LineChoice = ({
    type,
    at,
    onPick,
}: {
    /** The type of question. */
    type: string;
    at: { lat: number; lng: number };
    onPick: (line: string) => void;
}) => {
    const { stations, lines, failed, retry } = useLines();

    const [here, others] = useMemo(() => {
        const all = (lines ?? []).filter(
            // A line without a number belongs to no group
            (x) => !!lineFor(type, x.id),
        );
        const id = stations && nearestStation(stations, at)?.id;
        const place = stations?.find((x) =>
            allStops([x]).some((stop) => stop.properties.id === id),
        );
        const near = place ? linesAt(all, place) : [];
        return [near, all.filter((x) => !near.includes(x))];
    }, [lines, stations, type, at.lat, at.lng]);

    if (type === "same-mode") {
        return (
            <div className="grid grid-cols-3 gap-1">
                {transportsAt(stations ?? []).map((mode) => (
                    <button
                        key={mode}
                        type="button"
                        className={`${BUTTON} text-[15px] font-semibold`}
                        onClick={() => onPick(mode)}
                    >
                        {lineText({ type, line: mode })}
                    </button>
                ))}
            </div>
        );
    }

    if (!lines) {
        return (
            <div className="flex items-center justify-between gap-2 text-[15px]">
                <p role="status">
                    {failed ? "Could not load the lines." : "Loading lines…"}
                </p>
                {failed && (
                    <button type="button" className={BUTTON} onClick={retry}>
                        Retry
                    </button>
                )}
            </div>
        );
    }

    const section = (title: string, list: Line[]) =>
        list.length > 0 && (
            <div role="group" aria-label={title}>
                <h3 className="mb-1 text-[13px] font-semibold">{title}</h3>
                <div className="flex flex-wrap gap-1">
                    {list.map((line) => (
                        <button
                            key={line.id}
                            type="button"
                            aria-label={line.id}
                            onClick={() => onPick(line.id)}
                            className="flex min-h-11 min-w-12 items-center justify-center rounded-md px-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            <LineBadge
                                line={line}
                                among={list.map((x) => x.color)}
                                stacked
                            />
                        </button>
                    ))}
                </div>
            </div>
        );

    return (
        <div className="flex flex-col gap-2 text-foreground">
            {section("At the stop nearest to your pin", here)}
            {section("All lines", others)}
        </div>
    );
};
