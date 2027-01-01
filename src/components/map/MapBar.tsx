import { useStore } from "@nanostores/react";
import * as L from "leaflet";
import { useEffect, useRef } from "react";

import { X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { showQuestion } from "@/lib/appearance";
import { drawingQuestionKey } from "@/lib/context";
import { closeDivisions, OWN, shownDivisions, THEIRS } from "@/lib/divisions";
import { hider } from "@/lib/hider";
import { drawArea, mapPick } from "@/lib/mapOverlays";
import { numbers } from "@/lib/numbering";
import { chain, clearAssumptions } from "@/lib/share/manualAnswers";
import { scenario, stepColor } from "@/lib/whatIf";

/** A map behind a finger moves; a bar must not move it. */
const useStill = (shown: boolean) => {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!ref.current) return;
        L.DomEvent.disableClickPropagation(ref.current);
        L.DomEvent.disableScrollPropagation(ref.current);
    }, [shown]);
    return ref;
};

/** The answers which are only assumed, and what they would leave. */
const WhatIfBar = () => {
    const list = useStore(chain);
    const found = useStore(scenario);
    const $numbers = useStore(numbers);
    const ref = useStill(list.length > 0);
    if (!list.length) return null;
    const step = (key: number, answerId: string) =>
        found?.steps.find((x) => x.key === key && x.answerId === answerId);
    const current =
        !!found && list.every((x) => step(x.question.key, x.answerId));
    const percent = found ? Math.round(found.share * 100) : 0;
    return (
        <div ref={ref} className="jl-bar jl-bar-low" role="status">
            <div className="min-w-0 flex-1">
                <p className="text-[13px] leading-tight tabular-nums">
                    <b>What if:</b>{" "}
                    {current &&
                        (found.left === null
                            ? "Nothing left"
                            : `${found.share > 0 && percent < 1 ? "<1" : percent}% left${found.stations === null ? "" : `, ${found.stations} ${found.stations === 1 ? "station" : "stations"}`}`)}
                </p>
                <div className="-ml-1 flex overflow-x-auto">
                    {list.map(({ question: { key }, answerId }) => {
                        const known = step(key, answerId);
                        const at = found?.steps.indexOf(known!) ?? -1;
                        return (
                            <button
                                key={key}
                                type="button"
                                className="flex min-h-9 max-w-40 shrink-0 items-center gap-1 rounded-md px-1 text-[13px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                onClick={() => showQuestion(key, "questions")}
                            >
                                <span
                                    aria-hidden
                                    className="size-3 shrink-0 rounded-sm"
                                    style={{
                                        backgroundColor:
                                            at < 0
                                                ? "transparent"
                                                : stepColor(at),
                                    }}
                                />
                                <span className="min-w-0 truncate">
                                    Q{$numbers.get(key) ?? ""}{" "}
                                    {known?.label ?? "…"}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </div>
            <Button
                variant="outline"
                className="h-10 shrink-0 gap-1 px-2"
                onClick={clearAssumptions}
            >
                <X aria-hidden className="size-4" />
                Clear
            </Button>
        </div>
    );
};

/** What the map is waiting for, with a way out. */
/** For hiders: the zones a question is about, which can be small on the map. */
const DivisionBar = () => {
    const found = useStore(shownDivisions);
    const ref = useStill(!!found);
    if (!found) return null;
    const row = (color: string, who: string, name: string) => (
        <p className="flex items-center gap-1.5 text-[13px] leading-snug">
            <span
                aria-hidden
                className="size-3 shrink-0 rounded-sm"
                style={{ backgroundColor: color }}
            />
            <span className="min-w-0 break-words">
                {who}: <b>{name}</b>
            </span>
        </p>
    );
    return (
        <div ref={ref} className="jl-bar jl-bar-low" role="status">
            <div className="min-w-0 flex-1">
                {row(THEIRS, "Seekers", found.theirs?.name ?? "in no zone")}
                {found.placed &&
                    row(OWN, "You", found.own?.name ?? "in no zone")}
            </div>
            <Button
                variant="ghost"
                size="icon"
                className="size-10 shrink-0"
                aria-label="Take these zones off the map"
                onClick={() => closeDivisions(found.key)}
            >
                <X aria-hidden className="size-4" />
            </Button>
        </div>
    );
};

export const MapBar = () => {
    const { pick } = useStore(mapPick);
    const $drawArea = useStore(drawArea);
    const $drawingKey = useStore(drawingQuestionKey);
    const drawing = $drawArea || $drawingKey !== -1;
    const shown = !!pick || drawing;

    const hiding = useStore(hider).enabled;
    const ref = useStill(shown);

    if (!shown) return hiding ? <DivisionBar /> : <WhatIfBar />;

    return (
        <div ref={ref} className="jl-bar" role="status">
            <span>
                {pick
                    ? pick.hint
                    : $drawArea
                      ? "Draw the game area"
                      : "Draw on the map"}
            </span>
            <Button
                variant="outline"
                className="h-10 shrink-0 px-3"
                onClick={() => {
                    if (pick) {
                        mapPick.setKey("pick", undefined);
                    } else {
                        drawArea.set(false);
                        drawingQuestionKey.set(-1);
                    }
                }}
            >
                {pick ? "Cancel" : "Done drawing"}
            </Button>
        </div>
    );
};
