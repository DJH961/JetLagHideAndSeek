import { useStore } from "@nanostores/react";
import * as L from "leaflet";
import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import { drawingQuestionKey } from "@/lib/context";
import { drawArea, mapPick } from "@/lib/mapOverlays";

/** What the map is waiting for, with a way out. */
export const MapBar = () => {
    const { pick } = useStore(mapPick);
    const $drawArea = useStore(drawArea);
    const $drawingKey = useStore(drawingQuestionKey);
    const ref = useRef<HTMLDivElement>(null);
    const drawing = $drawArea || $drawingKey !== -1;
    const shown = !!pick || drawing;

    useEffect(() => {
        if (!ref.current) return;
        L.DomEvent.disableClickPropagation(ref.current);
        L.DomEvent.disableScrollPropagation(ref.current);
    }, [shown]);

    if (!shown) return null;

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
                className="h-10 shrink-0"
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
