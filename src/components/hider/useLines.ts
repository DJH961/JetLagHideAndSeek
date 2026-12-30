import { useEffect, useState } from "react";

import { type Line, loadLines } from "@/maps/lines";

import { useStationList } from "./useStationList";

/** Lines at all stations of the game area, ruled out or not. */
export const useLines = () => {
    const { stations, error, reload } = useStationList();
    const [lines, setLines] = useState<Line[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (!stations) return;
        const controller = new AbortController();
        setFailed(false);
        loadLines(stations, controller.signal)
            .then((found) => !controller.signal.aborted && setLines(found))
            .catch(() => !controller.signal.aborted && setFailed(true));
        return () => controller.abort();
    }, [stations, attempt]);

    return {
        stations,
        lines,
        failed,
        retry: () => setAttempt((n) => n + 1),
        /** Without the stations there are no lines to wait for either. */
        noStations: !!error,
        reload,
    };
};
