/** One line, reached from a badge: its stops, and its way on the map. */
import { useEffect, useRef } from "react";

import { shownLines } from "@/components/map/lineOverlay";
import { Row, Rows } from "@/components/tabs/parts";
import { type Badge, focusedLine } from "@/maps/stopLines";

import { useData } from "./stationData";
import { LineLead, LineStops, ShowLine } from "./StationRows";

export const LinePage = ({ line }: { line: Badge }) => {
    const { lines, ends, counts } = useData();
    const known = lines?.find((x) => x.id === line.id);
    const left = counts?.get(line.id);
    /** Once they decide themselves, it stays as they left it. */
    const touched = useRef(false);

    // On the map for as long as its stops are looked at
    useEffect(() => {
        touched.current = false;
        if (shownLines.get().includes(line.id)) return;
        shownLines.set([...shownLines.get(), line.id]);
        return () => {
            if (!touched.current)
                shownLines.set(shownLines.get().filter((x) => x !== line.id));
        };
    }, [line.id]);
    useEffect(() => () => focusedLine.set(null), []);

    return (
        <Rows>
            <Row
                lead={<LineLead line={known ?? line} />}
                strong
                title={
                    ends.get(line.id) ||
                    (left === undefined ? "On the map" : `${left} possible`)
                }
                hint={
                    ends.get(line.id) && left !== undefined
                        ? `${left} possible`
                        : undefined
                }
                end={
                    <ShowLine
                        line={line}
                        onTap={() => (touched.current = true)}
                    />
                }
            />
            <LineStops line={line} />
        </Rows>
    );
};
