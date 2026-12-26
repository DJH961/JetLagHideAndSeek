import { useEffect, useId, useMemo, useState } from "react";

import { PATTERN_SVG } from "@/lib/patterns";
import type { Pattern } from "@/lib/questionStyle";
import { pictureArea } from "@/lib/share/compare";
import type { Area, MapArea } from "@/maps/engine";
import type { Question } from "@/maps/schema";

import {
    frame,
    HEIGHT,
    path,
    type Position,
    type Project,
    WIDTH,
} from "./frame";

/** As on the map and in the bar at the top. */
const SIDES: { title: string; color: string; pattern: Pattern }[] = [
    { title: "Yours", color: "#0072B2", pattern: "diagonal" },
    { title: "Theirs", color: "#E69F00", pattern: "dots" },
];

/** Undefined while being worked out, or when it can't be. */
const useArea = (question: Question | null, mapData: MapArea | null) => {
    const sig = question && JSON.stringify(question.data);
    const [area, setArea] = useState<{ sig: string; area: Area | null }>();
    useEffect(() => {
        if (!question || !mapData) return;
        const controller = new AbortController();
        // After the text is on screen
        const timer = setTimeout(() => {
            pictureArea(question, mapData, controller.signal).then(
                (found) => setArea({ sig: sig!, area: found }),
                () => {},
            );
        });
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [sig, mapData]);
    return area && area.sig === sig ? area.area : undefined;
};

const pins = (question: Question): Position[] => {
    const data = question.data as any;
    return question.id === "thermometer"
        ? [
              [data.lngA, data.latA],
              [data.lngB, data.latB],
          ]
        : [[data.lng, data.lat]];
};

const Picture = ({
    side,
    question,
    game,
    area,
    project,
}: {
    side: (typeof SIDES)[number];
    question: Question;
    game: string;
    area: Area | null | undefined;
    project: Project;
}) => {
    const id = useId();
    const { size, body } = PATTERN_SVG[side.pattern](side.color);
    const shape = useMemo(() => path(area, project), [area, project]);
    return (
        <svg
            aria-hidden
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            className="w-full text-muted-foreground"
        >
            <defs>
                <pattern
                    id={id}
                    width={size}
                    height={size}
                    patternUnits="userSpaceOnUse"
                    dangerouslySetInnerHTML={{ __html: body }}
                />
            </defs>
            <path
                d={game}
                fill="currentColor"
                fillOpacity="0.1"
                stroke="currentColor"
                strokeWidth="0.8"
            />
            <path
                d={shape}
                fill={side.color}
                fillOpacity="0.3"
                fillRule="evenodd"
            />
            <path
                d={shape}
                fill={`url(#${id})`}
                fillRule="evenodd"
                stroke={side.color}
                strokeWidth="1"
            />
            {pins(question).map((position, i, all) => {
                const [x, y] = project(position);
                // A thermometer's start is hollow, its end filled
                const hollow = all.length > 1 && i === 0;
                return (
                    <circle
                        key={i}
                        cx={x}
                        cy={y}
                        r="3.5"
                        strokeWidth="1.5"
                        className={
                            hollow
                                ? "fill-background stroke-foreground"
                                : "fill-foreground stroke-background"
                        }
                    />
                );
            })}
        </svg>
    );
};

/**
 * Yours and theirs side by side, in the same view. `captions` names what each
 * is about, such as the nearest place.
 */
export const MiniMaps = ({
    mine,
    theirs,
    mapData,
    captions,
}: {
    mine: Question | null;
    theirs: Question | null;
    mapData: MapArea | null;
    captions: (string | null)[];
}) => {
    const questions = [mine, theirs];
    const areas = [useArea(mine, mapData), useArea(theirs, mapData)];
    const points = questions.flatMap((q) => (q ? pins(q) : []));
    const project = useMemo(
        () => mapData && frame(mapData, areas, points),
        [mapData, areas[0], areas[1], JSON.stringify(points)],
    );
    const game = useMemo(
        () => (project ? path(mapData, project) : ""),
        [mapData, project],
    );

    return (
        <span className="grid grid-cols-2 gap-2 text-left">
            {SIDES.map((side, i) => {
                const question = questions[i];
                return (
                    <span key={side.title} className="flex min-w-0 flex-col">
                        <span className="text-[13px] font-semibold">
                            {side.title}
                        </span>
                        {!question ? (
                            <span className="flex aspect-[5/4] items-center justify-center rounded-md border border-dashed border-muted-foreground p-1 text-center text-[13px] text-muted-foreground">
                                Not on {i === 0 ? "your" : "their"} map
                            </span>
                        ) : project ? (
                            <Picture
                                side={side}
                                question={question}
                                game={game}
                                area={areas[i]}
                                project={project}
                            />
                        ) : (
                            <span className="block aspect-[5/4] rounded-md bg-muted" />
                        )}
                        {captions[i] && (
                            <span className="break-words text-[13px]">
                                {captions[i]}
                            </span>
                        )}
                    </span>
                );
            })}
        </span>
    );
};
