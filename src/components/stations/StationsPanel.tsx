/** The Stations tab: what the map shows, and what is still possible. */
import { persistentAtom } from "@nanostores/persistent";
import { useStore } from "@nanostores/react";
import _ from "lodash";
import { atom } from "nanostores";
import { useDeferredValue, useMemo, useState } from "react";

import {
    cancelZones,
    retryZones,
    selectedStation,
    shownStation,
    startStationsController,
    zoneNotices,
    zoneStatus,
} from "@/components/hider/stationsController";
import { actionClass } from "@/components/hider/styles";
import { kindsOf } from "@/components/hider/useStationList";
import {
    BusFront,
    ChevronDown,
    ChevronRight,
    ChevronsDownUp,
    ChevronsUpDown,
    TrainFront,
} from "@/components/icons";
import { Row, Rows } from "@/components/tabs/parts";
import { TabPages } from "@/components/tabs/TabPages";
import { displayHidingZones, trainStations } from "@/lib/context";
import { openPage } from "@/lib/panelPages";
import { stationSearch } from "@/lib/searchStation";
import type { StationPlace } from "@/maps/api";
import { allStops } from "@/maps/geo-utils";
import { type Line, linesAt } from "@/maps/lines";
import { focusedLine, matchesSearch } from "@/maps/stopLines";

import { LinePage } from "./LinePage";
import { LinesMissing, LineView } from "./LineView";
import { OutPage } from "./OutPage";
import { SearchField } from "./SearchField";
import { SearchPage, SearchSign } from "./SearchPage";
import {
    byName,
    idOf,
    nameOf,
    StationContext,
    useData,
    useStationData,
} from "./stationData";
import { StationPage } from "./StationPage";
import {
    Folding,
    LineRow,
    lineTitle,
    MODE_NAMES,
    Paged,
    StationRow,
} from "./StationRows";
import { LinesButton, ViewChoice } from "./StationViews";
import { Notices, Status } from "./Status";

// Imported with the app, so zones are found while the panel is closed
startStationsController();

type Grouping = "line" | "kind" | "none";

const GROUPINGS: [Grouping, string][] = [
    ["line", "By line"],
    ["kind", "By type"],
    ["none", "A to Z"],
];
const stationGrouping = persistentAtom<Grouping>("stationGrouping", "line");

/**
 * Whether the rows are closed, and which were tapped to differ from that.
 * Kept outside the list, so it survives updates and switching tabs.
 */
const foldedGroups = atom({ all: true, except: [] as string[] });

const useFolds = () => {
    const folded = useStore(foldedGroups);
    return {
        allOpen: !folded.all,
        isOpen: (key: string) => folded.all === folded.except.includes(key),
        toggle: (key: string) =>
            foldedGroups.set({
                all: folded.all,
                except: _.xor(folded.except, [key]),
            }),
        setAll: (open: boolean) => foldedGroups.set({ all: !open, except: [] }),
    };
};

/** Some stations under a name, such as those of one type. */
const PlaceFold = ({
    id,
    title,
    places,
}: {
    id: string;
    title: string;
    places: StationPlace[];
}) => {
    const { isOpen, toggle } = useFolds();
    const open = isOpen(id);
    return (
        <Folding
            open={open}
            height={53 * Math.min(places.length, 50)}
            row={
                <Row
                    icon={TrainFront}
                    strong
                    title={title}
                    hint={`${places.length} possible`}
                    arrow={open ? "up" : "down"}
                    onClick={() => toggle(id)}
                />
            }
        >
            <div className="divide-y bg-background">
                <Paged items={places}>
                    {(place) => <StationRow key={idOf(place)} place={place} />}
                </Paged>
            </div>
        </Folding>
    );
};

const LineRows = ({ lines }: { lines: Line[] }) => {
    const { isOpen, toggle } = useFolds();
    return lines.map((line) => (
        <LineRow
            key={line.id}
            line={line}
            open={isOpen(line.id)}
            onToggle={() => toggle(line.id)}
        />
    ));
};

/** Trains and trams first; the many buses as one row to open. */
const ByLine = ({ lines, left }: { lines: Line[]; left: StationPlace[] }) => {
    const { counts } = useData();
    const { isOpen, toggle } = useFolds();
    const inPlay = lines.filter((x) => !counts || counts.get(x.id)! > 0);
    const [buses, rail] = _.partition(inPlay, (x) => x.mode === "bus");
    const unknown = useMemo(
        () =>
            _.sortBy(
                left.filter((x) => linesAt(lines, x).length === 0),
                byName,
            ),
        [left, lines],
    );
    // Nothing else to see: no need to open them first
    const alone = rail.length === 0;
    const open = alone || isOpen("buses");
    if (!inPlay.length && !unknown.length) return null;
    return (
        <Rows label="Lines">
            <LineRows lines={_.sortBy(rail, (x) => x.mode !== "train")} />
            {buses.length > 0 && !alone && (
                <Row
                    icon={BusFront}
                    strong
                    title={MODE_NAMES.bus[1]}
                    hint={`${buses.length} ${buses.length === 1 ? "line" : "lines"}`}
                    arrow={open ? "up" : "down"}
                    onClick={() => toggle("buses")}
                />
            )}
            {open && <LineRows lines={buses} />}
            {unknown.length > 0 && (
                <PlaceFold
                    id="no line"
                    title="Line not known"
                    places={unknown}
                />
            )}
        </Rows>
    );
};

const ByKind = ({ left }: { left: StationPlace[] }) => {
    const groups = useMemo(() => {
        const found = new Map<string, StationPlace[]>();
        for (const place of _.sortBy(left, byName)) {
            for (const kind of new Set(allStops([place]).flatMap(kindsOf))) {
                found.set(kind, [...(found.get(kind) ?? []), place]);
            }
        }
        return _.sortBy([...found], ([, list]) => list.length);
    }, [left]);
    return (
        groups.length > 0 && (
            <Rows label="Types">
                {groups.map(([kind, list]) => (
                    <PlaceFold
                        key={kind}
                        id={`type ${kind}`}
                        title={`${kind}s`}
                        places={list}
                    />
                ))}
            </Rows>
        )
    );
};

const Found = ({ wanted }: { wanted: string }) => {
    const { lines, places, left, possible, badgesOf, ends } = useData();
    const word = wanted.toLowerCase();
    const found = useMemo(() => {
        const list = _.sortBy(places ?? left, byName).filter((x) =>
            matchesSearch(nameOf(x), badgesOf(x), wanted),
        );
        return _.partition(list, (x) => possible.has(idOf(x))).flat();
    }, [places, left, possible, badgesOf, wanted]);
    const named = (lines ?? []).filter(
        (x) =>
            [x.ref.toLowerCase(), x.id.toLowerCase()].includes(word) ||
            (word.length > 2 && ends.get(x.id)?.toLowerCase().includes(word)),
    );
    if (!found.length && !named.length)
        return <p className="px-4 text-[13px]">No station with that name.</p>;
    return (
        <>
            {named.length > 0 && (
                <Rows label="Lines">
                    <LineRows lines={named} />
                </Rows>
            )}
            {found.length > 0 && (
                <Rows label="Stations">
                    <Paged key={wanted} items={found}>
                        {(place) => (
                            <StationRow key={idOf(place)} place={place} />
                        )}
                    </Paged>
                </Rows>
            )}
        </>
    );
};

const Main = () => {
    const data = useData();
    const { places, lines, on, left, disregarded, failed, retry } = data;
    const status = useStore(zoneStatus);
    const notices = useStore(zoneNotices);
    const selected = useStore(selectedStation);
    const mark = useStore(shownStation);
    const circles = useStore(trainStations).length;
    const [search, setSearch] = useState("");
    const grouping = useStore(stationGrouping);
    const { allOpen, setAll } = useFolds();
    // The field stays quick while thousands of stops are looked through
    const wanted = useDeferredValue(search.trim());

    const loading =
        circles === 0 && (status.state === "loading" || (on && !places));
    const total = Math.max(places?.length ?? 0, left.length);
    const gone = total - left.length;
    // The zones say already that the map server does not answer
    const lineProblem =
        grouping === "line" && !lines && status.state !== "error";

    return (
        <>
            <SearchSign />
            <div className="mx-2 flex shrink-0 gap-1">
                <ViewChoice className="flex-1" />
                <LinesButton />
            </div>
            <Status
                status={status}
                loading="Finding hiding zones…"
                failed={
                    circles > 0
                        ? "Zones may be out of date."
                        : "Could not load zones."
                }
                onCancel={cancelZones}
                onRetry={() => {
                    retryZones();
                    if (failed) retry();
                }}
            />
            <Notices list={notices} />
            {selected && mark && (
                <Rows>
                    <Row
                        strong
                        title={mark.name}
                        hint="Only this zone is on the map"
                        selected
                        onClick={() => openPage("stations", "station", "half")}
                        end={
                            <button
                                type="button"
                                className={actionClass}
                                onClick={() => selectedStation.set("")}
                            >
                                Show all
                            </button>
                        }
                    />
                </Rows>
            )}
            {!on ? (
                <Rows>
                    <Row
                        title="Possible stations are off"
                        hint="They are not worked out on this phone."
                        end={
                            <button
                                type="button"
                                className={actionClass}
                                onClick={() => displayHidingZones.set(true)}
                            >
                                Turn on
                            </button>
                        }
                    />
                </Rows>
            ) : (
                <>
                    <div className="flex shrink-0 items-center pl-4 pr-2">
                        <h3 className="min-w-0 flex-1 text-[17px] font-semibold leading-tight tabular-nums">
                            {loading
                                ? "Still possible"
                                : `${left.length} of ${total} still possible`}
                        </h3>
                        {!loading && (
                            <button
                                type="button"
                                aria-label={`${gone} out, and why`}
                                onClick={() => openPage("stations", "out")}
                                className="-my-1 flex min-h-11 shrink-0 items-center gap-1 rounded-md px-2 text-[13px] tabular-nums text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                {gone} out
                                <ChevronRight className="size-4" aria-hidden />
                            </button>
                        )}
                    </div>
                    <div className="mx-2 flex shrink-0 flex-wrap gap-1">
                        <SearchField
                            label="Search station by name or line"
                            value={search}
                            onChange={setSearch}
                            className="flex-[1_1_7.5rem]"
                        />
                        <span className="flex shrink-0 gap-1">
                            <span className="relative flex shrink-0">
                                <select
                                    aria-label="Order of the stations"
                                    value={grouping}
                                    onChange={(e) =>
                                        stationGrouping.set(
                                            e.target.value as Grouping,
                                        )
                                    }
                                    className="min-h-11 cursor-pointer appearance-none rounded-md border border-input bg-card pl-3 pr-8 text-[15px] font-semibold text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-[359px]:pl-2 max-[359px]:pr-7 max-[359px]:text-[13px]"
                                >
                                    {GROUPINGS.map(([value, name]) => (
                                        <option key={value} value={value}>
                                            {name}
                                        </option>
                                    ))}
                                </select>
                                <ChevronDown
                                    aria-hidden
                                    className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 max-[359px]:right-2"
                                />
                            </span>
                            {!wanted && grouping !== "none" && (
                                <button
                                    type="button"
                                    aria-label={
                                        allOpen ? "Collapse all" : "Expand all"
                                    }
                                    title={
                                        allOpen ? "Collapse all" : "Expand all"
                                    }
                                    onClick={() => setAll(!allOpen)}
                                    className="flex w-11 shrink-0 items-center justify-center rounded-md border border-input bg-card hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                    {allOpen ? (
                                        <ChevronsDownUp
                                            className="size-4"
                                            aria-hidden
                                        />
                                    ) : (
                                        <ChevronsUpDown
                                            className="size-4"
                                            aria-hidden
                                        />
                                    )}
                                </button>
                            )}
                        </span>
                    </div>
                    {lineProblem && <LinesMissing />}
                    {wanted ? (
                        <Found wanted={wanted} />
                    ) : grouping === "line" && lines ? (
                        <ByLine lines={lines} left={left} />
                    ) : grouping === "kind" ? (
                        <ByKind left={left} />
                    ) : (
                        left.length > 0 && (
                            <Rows label="Stations">
                                <Paged items={_.sortBy(left, byName)}>
                                    {(place) => (
                                        <StationRow
                                            key={idOf(place)}
                                            place={place}
                                        />
                                    )}
                                </Paged>
                            </Rows>
                        )
                    )}
                    {left.length === 0 && !loading && !wanted && (
                        <p className="px-4 text-[13px]">
                            {disregarded.length > 0
                                ? "No station is left. Check the answers, or bring one back."
                                : "No station is left. Check the answers."}
                        </p>
                    )}
                </>
            )}
        </>
    );
};

export function StationsPanel() {
    const data = useStationData();
    const mark = useStore(shownStation);
    const line = useStore(focusedLine);
    const search = useStore(stationSearch);
    const gone = (data.places?.length ?? 0) - data.left.length;
    return (
        <StationContext.Provider value={data}>
            <TabPages
                panel="stations"
                root={{ rules: "hiding", content: <Main /> }}
                pages={{
                    lines: {
                        title: "Lines",
                        rules: "hiding",
                        content: <LineView />,
                    },
                    out: {
                        title: `${Math.max(0, gone)} out`,
                        rules: "hiding",
                        content: <OutPage />,
                    },
                    line: !!line && {
                        title: lineTitle(line),
                        rules: "hiding",
                        content: <LinePage line={line} />,
                    },
                    station: !!mark && {
                        title: mark.name || "Station",
                        rules: "hiding",
                        content: <StationPage id={mark.id} />,
                    },
                    search: !!search &&
                        !search.hider && {
                            title: "The zone you search",
                            rules: "endgame",
                            content: <SearchPage />,
                        },
                }}
            />
        </StationContext.Provider>
    );
}
