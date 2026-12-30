/** The small button on the map for the station views and the lines. */
import { useStore } from "@nanostores/react";
import { Route } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { shownLines } from "@/components/map/lineOverlay";
import { panel } from "@/lib/appearance";
import { openPage } from "@/lib/panelPages";
import { stationSearch } from "@/lib/searchStation";
import { cn } from "@/lib/utils";

import { useStationView, ViewChoice, VIEWS } from "./StationViews";

/** Beside an open panel only a wide screen has the room. */
const useRoom = () => {
    const open = useStore(panel);
    const [wide, setWide] = useState(false);
    useEffect(() => {
        const media = window.matchMedia("(min-width: 768px)");
        const update = () => setWide(media.matches);
        update();
        media.addEventListener("change", update);
        return () => media.removeEventListener("change", update);
    }, []);
    return open === "map" || (wide && open !== "stations");
};

const Views = () => {
    const [open, setOpen] = useState(false);
    const { view } = useStationView();
    const lines = useStore(shownLines).length;
    const box = useRef<HTMLDivElement>(null);
    const { label, icon: Icon } = VIEWS.find((x) => x.value === view)!;

    useEffect(() => {
        if (!open) return;
        const close = (event: Event) => {
            if (!box.current?.contains(event.target as Node)) setOpen(false);
        };
        const escape = (event: KeyboardEvent) =>
            event.key === "Escape" && setOpen(false);
        document.addEventListener("pointerdown", close, true);
        document.addEventListener("keydown", escape);
        return () => {
            document.removeEventListener("pointerdown", close, true);
            document.removeEventListener("keydown", escape);
        };
    }, [open]);

    return (
        <div ref={box} className="relative">
            <button
                type="button"
                aria-label={`Stations and lines on the map: ${label}`}
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className="leaflet-full-screen-specific-name relative flex size-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-md border border-input bg-card text-foreground shadow-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                <Icon aria-hidden className="size-5" />
                <span className="text-[11px] leading-none">{label}</span>
                {lines > 0 && (
                    <span className="absolute -right-1 -top-1 min-w-4 rounded-full border border-card bg-foreground px-1 text-center text-xs font-semibold leading-4 tabular-nums text-card">
                        {lines}
                    </span>
                )}
            </button>
            {open && (
                <div className="jl-views flex flex-col gap-1 rounded-md border border-input bg-background p-1 text-foreground shadow-md">
                    <ViewChoice />
                    <button
                        type="button"
                        className={cn(
                            "flex min-h-11 items-center gap-2 rounded-md border border-input bg-card px-3 text-left text-[15px] font-semibold hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        )}
                        onClick={() => openPage("stations", "lines", "half")}
                    >
                        <Route aria-hidden className="size-4 shrink-0" />
                        <span className="min-w-0 flex-1">Lines</span>
                        <span className="text-[13px] font-normal tabular-nums text-muted-foreground">
                            {lines > 0 ? `${lines} on the map` : "None shown"}
                        </span>
                    </button>
                </div>
            )}
        </div>
    );
};

export const MapViews = () => {
    const room = useRoom();
    // One zone alone is on the map then
    const searching = !!useStore(stationSearch);
    return room && !searching ? <Views /> : null;
};
