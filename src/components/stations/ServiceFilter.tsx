/** Leaving out the stations which hardly have a bus, by the area's timetable. */
import { useStore } from "@nanostores/react";
import _ from "lodash";
import {
    CalendarOff,
    ChevronDown,
    CircleHelp,
    Clock,
    GraduationCap,
    Undo2,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";

import { actionClass, inputClass } from "@/components/hider/styles";
import { packAt } from "@/lib/areas";
import { disabledStations } from "@/lib/context";
import type { askStationsAndFilter } from "@/lib/game/askedFilter";
import { isLocked } from "@/lib/game/ledger";
import { cn } from "@/lib/utils";
import type { StationPlace } from "@/maps/api";
import {
    applyFilter,
    classify,
    type FilterState,
    type Group,
    groupOf,
    type Info,
    loadService,
    matchStations,
    NO_FILTER,
    type ServiceData,
    serviceFilter,
    serviceNotes,
} from "@/maps/service";

const PAGE = 50;

const isoToday = () => new Date().toLocaleDateString("sv-SE");
const dayText = (iso: string) =>
    new Date(`${iso}T12:00`).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
    });

const noteOf = ({ status, probably }: Info, day: string) =>
    status === "school"
        ? probably
            ? "School only, by the timetable"
            : "School only"
        : status === "none"
          ? day === isoToday()
              ? "Not served today"
              : `Not served on ${dayText(day)}`
          : status === "paused"
            ? "Paused in the holidays"
            : null;

/** The timetable and what it says about each station, where an area has one. */
export function useService(stations: StationPlace[] | null) {
    const filter = useStore(serviceFilter);
    const pack = useMemo(() => {
        for (const x of stations ?? []) {
            const [lng, lat] = x.geometry.coordinates;
            const found = packAt(lat, lng, (p) => p.timetable);
            if (found) return found;
        }
    }, [stations]);
    const here = !!pack;
    const [loaded, setLoaded] = useState<[string, ServiceData] | null>(null);
    const data = loaded && loaded[0] === pack?.id ? loaded[1] : null;
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (!pack) return;
        setFailed(false);
        loadService(pack.id).then(
            (found) => setLoaded([pack.id, found]),
            () => setFailed(true),
        );
    }, [pack?.id, attempt]);

    const matches = useMemo(
        () => (here && data ? matchStations(stations!, data) : null),
        [here, data, stations],
    );
    // A day gone by means today again
    const day =
        filter.day && filter.day >= isoToday() ? filter.day : isoToday();
    const infos = useMemo(
        () =>
            matches && data
                ? classify(matches, data, day, filter.from, filter.to)
                : null,
        [matches, data, day, filter.from, filter.to],
    );
    useEffect(() => {
        serviceNotes.set(
            _.omitBy(
                _.mapValues(infos ?? {}, (info) => noteOf(info, day)),
                _.isNull,
            ) as Record<string, string>,
        );
    }, [infos, day]);

    return {
        here,
        credit: pack?.timetable?.credit,
        data,
        matches,
        infos,
        day,
        failed,
        retry: () => setAttempt((n) => n + 1),
    };
}

const GROUPS: { group: Group; icon: typeof Clock }[] = [
    { group: "school", icon: GraduationCap },
    { group: "none", icon: CalendarOff },
    { group: "few", icon: Clock },
];

/** At a switch whose change the other side has to agree to. */
export const WaitingNote = () => (
    <span role="status" className="block text-[13px] font-semibold">
        Asked, waiting for the other side
    </span>
);

export function ServiceFilter({
    service: { here, credit, data, matches, infos, day, failed, retry },
    stations,
    waiting,
    ask,
    row,
}: {
    service: ReturnType<typeof useService>;
    stations: StationPlace[];
    /** Labels of the changes which wait for the other side. */
    waiting: string[];
    ask: typeof askStationsAndFilter;
    row: (station: StationPlace) => ReactNode;
}) {
    const filter = useStore(serviceFilter);
    const disabled = useStore(disabledStations);
    const locked = useStore(isLocked);
    const [open, setOpen] = useState<Group | "unknown" | null>(null);
    const [shown, setShown] = useState(PAGE);
    const [last, setLast] = useState<{
        before: FilterState;
        on: string[];
        off: string[];
    } | null>(null);

    // A new game brought every station back: the switches are off again
    const stale =
        !locked &&
        filter.mine.length > 0 &&
        !filter.mine.some((id) => disabled.includes(id));
    useEffect(() => {
        if (stale) serviceFilter.set({ ...NO_FILTER, keep: filter.keep });
    }, [stale]);

    if (!here) return null;

    const change = (more: Partial<FilterState>, label: string) => {
        const before = serviceFilter.get();
        const next = { ...before, ...more };
        if (!matches || !data) return;
        const when = next.day && next.day >= isoToday() ? next.day : isoToday();
        const { state, on, off } = applyFilter(
            next,
            classify(matches, data, when, next.from, next.to),
            disabledStations.get(),
        );
        // Outside the timetable nothing is known, so nothing changes
        if (!data.days.includes(when)) {
            serviceFilter.set(next);
            return;
        }
        // Nothing to agree to
        if (!on.length && !off.length) return void serviceFilter.set(state);
        const moved = _.pickBy(
            next.on,
            (is, group) => is !== before.on[group as Group],
        );
        const result = ask({ on, off }, label, {
            kind: "filter",
            on: moved,
            more: _.pick(more, ["day", "from", "to"]),
        });
        // During a game there is nothing to undo until it is agreed to
        setLast(result === "changed" ? { before, on, off } : null);
    };

    const undo = () => {
        if (!last) return;
        ask({ on: last.off, off: last.on }, "Undo the service filter", {
            kind: "hand",
        });
        serviceFilter.set(last.before);
        setLast(null);
    };

    const known = !!data && data.days.includes(day);
    const inGroup = (group: Group) =>
        stations.filter(
            (x) =>
                groupOf(infos?.[x.properties.id]?.status ?? "unknown") ===
                group,
        );
    const counted = (group: Group, status: (info: Info) => unknown) =>
        inGroup(group).filter((x) => status(infos![x.properties.id])).length;
    const unknown = stations.filter(
        (x) => (infos?.[x.properties.id]?.status ?? "unknown") === "unknown",
    );
    const labels: Record<Group, string> = {
        school: "School buses only",
        none:
            day === isoToday()
                ? "Not served today"
                : `Not served on ${dayText(day)}`,
        few: "Under 1 an hour",
    };
    const hours = (key: "from" | "to", label: string) => (
        <select
            aria-label={label}
            className={cn(inputClass, "w-[4.5rem] shrink-0 px-1")}
            value={filter[key]}
            onChange={(e) =>
                change({ [key]: Number(e.target.value) }, "Game hours")
            }
        >
            {_.range(
                key === "from" ? 0 : filter.from + 1,
                key === "from" ? filter.to : 25,
            ).map((hour) => (
                <option key={hour} value={hour}>
                    {hour}:00
                </option>
            ))}
        </select>
    );

    return (
        <section aria-label="Service" className="flex flex-col gap-1">
            <div className="flex min-h-11 items-center justify-between gap-2">
                <h4 className="text-[15px] font-semibold">Service</h4>
                {last && (
                    <button
                        type="button"
                        className={cn(actionClass, "gap-1.5 text-[13px]")}
                        onClick={undo}
                    >
                        <Undo2 className="size-4" aria-hidden />
                        Undo
                    </button>
                )}
            </div>
            {failed ? (
                <div className="flex items-center justify-between gap-2">
                    <p className="text-[13px]">No timetable to be had.</p>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={retry}
                    >
                        Retry
                    </button>
                </div>
            ) : !data || !infos ? (
                <p role="status" className="text-[13px]">
                    Loading the timetable…
                </p>
            ) : (
                <>
                    <div className="flex gap-1">
                        <input
                            type="date"
                            aria-label="Day of the game"
                            className={cn(inputClass, "flex-1 px-2")}
                            min={isoToday()}
                            value={day}
                            onChange={(e) =>
                                change(
                                    { day: e.target.value || null },
                                    "Day of the game",
                                )
                            }
                        />
                        {hours("from", "Game starts")}
                        {hours("to", "Game ends")}
                    </div>
                    {!known && (
                        <p
                            role="status"
                            className="text-[13px] text-destructive"
                        >
                            {day > data.until
                                ? `The timetable ends on ${dayText(data.until)}.`
                                : `The timetable starts on ${dayText(data.days[0])}.`}
                        </p>
                    )}
                    <p className="text-right text-[11px] text-muted-foreground">
                        Leave out
                    </p>
                    <ul className="flex flex-col">
                        {GROUPS.map(({ group, icon: Icon }) => {
                            const list = inGroup(group);
                            const on = filter.on[group];
                            const more =
                                group === "school"
                                    ? counted(group, (x) => x.probably)
                                    : group === "none"
                                      ? counted(
                                            group,
                                            (x) => x.status === "paused",
                                        )
                                      : 0;
                            return (
                                <li key={group}>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            aria-expanded={open === group}
                                            disabled={!list.length}
                                            className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md text-left text-[15px] hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                            onClick={() => {
                                                setOpen(
                                                    open === group
                                                        ? null
                                                        : group,
                                                );
                                                setShown(PAGE);
                                            }}
                                        >
                                            <Icon
                                                className="size-5 shrink-0"
                                                aria-hidden
                                            />
                                            <span className="min-w-0 flex-1">
                                                {labels[group]}:{" "}
                                                <b className="tabular-nums">
                                                    {list.length}
                                                </b>
                                                {waiting.some((label) =>
                                                    label.endsWith(
                                                        `: ${labels[group]}`,
                                                    ),
                                                ) && <WaitingNote />}
                                                {more > 0 && (
                                                    <span className="block text-[12px] text-muted-foreground">
                                                        {group === "school"
                                                            ? `${more} by the timetable alone`
                                                            : `${more} only paused in the holidays`}
                                                    </span>
                                                )}
                                            </span>
                                            {list.length > 0 && (
                                                <ChevronDown
                                                    className={cn(
                                                        "size-4 shrink-0",
                                                        open === group &&
                                                            "rotate-180",
                                                    )}
                                                    aria-hidden
                                                />
                                            )}
                                        </button>
                                        <button
                                            type="button"
                                            role="switch"
                                            aria-checked={on}
                                            aria-label={`Leave out: ${labels[group]}`}
                                            disabled={!known}
                                            className="flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                                            onClick={() =>
                                                change(
                                                    {
                                                        on: {
                                                            ...filter.on,
                                                            [group]: !on,
                                                        },
                                                    },
                                                    `${on ? "Use" : "Leave out"}: ${labels[group]}`,
                                                )
                                            }
                                        >
                                            <span
                                                aria-hidden
                                                className={cn(
                                                    "flex h-5 w-9 rounded-full border p-0.5",
                                                    on
                                                        ? "justify-end border-primary bg-primary"
                                                        : "justify-start border-muted-foreground",
                                                )}
                                            >
                                                <span
                                                    className={cn(
                                                        "size-3.5 rounded-full",
                                                        on
                                                            ? "bg-primary-foreground"
                                                            : "bg-muted-foreground",
                                                    )}
                                                />
                                            </span>
                                        </button>
                                    </div>
                                    {open === group && (
                                        <ul className="ml-2 flex flex-col border-l pl-2">
                                            {list.slice(0, shown).map(row)}
                                            {list.length > shown && (
                                                <li>
                                                    <button
                                                        type="button"
                                                        className={cn(
                                                            actionClass,
                                                            "w-full",
                                                        )}
                                                        onClick={() =>
                                                            setShown(
                                                                shown + PAGE,
                                                            )
                                                        }
                                                    >
                                                        Show more (
                                                        {list.length - shown}{" "}
                                                        left)
                                                    </button>
                                                </li>
                                            )}
                                        </ul>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                    {known && !(filter.on.school && filter.on.none) && (
                        <button
                            type="button"
                            className={actionClass}
                            disabled={
                                !inGroup("school").length &&
                                !inGroup("none").length
                            }
                            onClick={() =>
                                change(
                                    {
                                        on: {
                                            ...filter.on,
                                            school: true,
                                            none: true,
                                        },
                                    },
                                    "Leave out school only and unserved stops",
                                )
                            }
                        >
                            Leave out both
                        </button>
                    )}
                    {known && unknown.length > 0 && (
                        <>
                            <button
                                type="button"
                                aria-expanded={open === "unknown"}
                                className="flex min-h-11 items-center gap-2 rounded-md text-left text-[15px] hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                onClick={() =>
                                    setOpen(
                                        open === "unknown" ? null : "unknown",
                                    )
                                }
                            >
                                <CircleHelp
                                    className="size-5 shrink-0"
                                    aria-hidden
                                />
                                <span className="min-w-0 flex-1">
                                    Not in the timetable:{" "}
                                    <b className="tabular-nums">
                                        {unknown.length}
                                    </b>
                                    <span className="block text-[12px] text-muted-foreground">
                                        They stay. Check them by hand.
                                    </span>
                                </span>
                                <ChevronDown
                                    className={cn(
                                        "size-4 shrink-0",
                                        open === "unknown" && "rotate-180",
                                    )}
                                    aria-hidden
                                />
                            </button>
                            {open === "unknown" && (
                                <ul className="ml-2 flex flex-col border-l pl-2">
                                    {unknown.map(row)}
                                </ul>
                            )}
                        </>
                    )}
                    <p className="text-[11px] text-muted-foreground">
                        {credit}. From {dayText(data.made)}, read until{" "}
                        {dayText(data.until)}.
                    </p>
                </>
            )}
        </section>
    );
}
