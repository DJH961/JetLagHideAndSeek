/** The stations no longer possible: why, and the way back for some. */
import { useStore } from "@nanostores/react";
import _ from "lodash";
import { useState } from "react";

import type { RuledOutGroup } from "@/components/hider/ruledOut";
import { actionClass } from "@/components/hider/styles";
import { Heading, Row, Rows, SwitchRow } from "@/components/tabs/parts";
import { displayHidingZones, disregardedStations } from "@/lib/context";
import { numbers } from "@/lib/numbering";
import { curseTitle } from "@/lib/questionStyle";
import { questionTitle } from "@/lib/share/send";
import type { StationPlace } from "@/maps/api";

import { byName, idOf, nameOf, useData } from "./stationData";
import { toggleDisregard } from "./StationPage";
import { Folding, Paged, StationRow } from "./StationRows";

const count = (n: number) => `${n} ${n === 1 ? "station" : "stations"}`;

const Fold = ({
    title,
    hint,
    places,
}: {
    title: string;
    hint: string;
    places: StationPlace[];
}) => {
    const { out } = useData();
    const numberOf = useStore(numbers);
    const [open, setOpen] = useState(false);
    return (
        <Folding
            open={open}
            height={53 * Math.min(places.length, 50)}
            row={
                <Row
                    strong
                    title={title}
                    hint={hint}
                    arrow={open ? "up" : "down"}
                    onClick={() => setOpen(!open)}
                />
            }
        >
            <div className="divide-y bg-background">
                <Paged items={_.sortBy(places, byName)}>
                    {(place) => {
                        const earlier = out.get(idOf(place))?.earlier;
                        return (
                            <StationRow
                                key={idOf(place)}
                                place={place}
                                quiet
                                hint={
                                    earlier &&
                                    `Station itself out since ${
                                        curseTitle(earlier) ??
                                        `question ${numberOf.get(earlier.key)}`
                                    }`
                                }
                            />
                        );
                    }}
                </Paged>
            </div>
        </Folding>
    );
};

const Section = ({
    title,
    note,
    groups,
}: {
    title: string;
    note: string;
    groups: RuledOutGroup[];
}) => {
    const { out } = useData();
    if (!groups.length) return null;
    return (
        <>
            <Heading>{title}</Heading>
            <p className="-mt-1 px-4 text-[13px] text-muted-foreground">
                {note}
            </p>
            <Rows label={title}>
                {groups.map(({ question, stations }) => {
                    const places = stations.map((x) => x.place);
                    const curse = curseTitle(question);
                    return (
                        <Fold
                            key={question.key}
                            title={
                                curse ??
                                out.get(idOf(places[0]))?.why ??
                                "Question"
                            }
                            hint={[
                                !curse && questionTitle(question),
                                count(places.length),
                            ]
                                .filter(Boolean)
                                .join(", ")}
                            places={places}
                        />
                    );
                })}
            </Rows>
        </>
    );
};

export const OutPage = () => {
    const { places, found, disregarded, possible, out, on, known } = useData();
    const rest = known
        ? (places ?? []).filter(
              (x) => !possible.has(idOf(x)) && !out.has(idOf(x)),
          )
        : [];
    const nothing =
        !disregarded.length &&
        !rest.length &&
        !found?.byLocation.length &&
        !found?.fully.length;
    return (
        <>
            {disregarded.length > 0 && (
                <>
                    <Heading
                        right={
                            <button
                                type="button"
                                className={`${actionClass} -mr-2 text-[13px]`}
                                onClick={() => {
                                    const back = new Set(disregarded.map(idOf));
                                    disregardedStations.set(
                                        disregardedStations
                                            .get()
                                            .filter((id) => !back.has(id)),
                                    );
                                }}
                            >
                                Bring all back
                            </button>
                        }
                    >
                        Disregarded, {disregarded.length}
                    </Heading>
                    <Rows label="Disregarded">
                        <Paged items={_.sortBy(disregarded, byName)}>
                            {(place) => (
                                <StationRow
                                    key={idOf(place)}
                                    place={place}
                                    end={
                                        <button
                                            type="button"
                                            aria-label={`Bring back ${nameOf(place)}`}
                                            className={`${actionClass} -mr-2 text-[13px]`}
                                            onClick={() =>
                                                toggleDisregard(
                                                    idOf(place),
                                                    false,
                                                )
                                            }
                                        >
                                            Bring back
                                        </button>
                                    }
                                />
                            )}
                        </Paged>
                    </Rows>
                </>
            )}
            <Section
                title="Part of the zone still open"
                note="The station does not fit an answer. Check these if an answer came from the hiders' own spot."
                groups={found?.byLocation ?? []}
            />
            <Section
                title="Fully out"
                note="No part of the zone is left."
                groups={found?.fully ?? []}
            />
            {found && rest.length > 0 && (
                <Rows>
                    <Fold
                        title="Not in play"
                        hint={`Their zone is not in the game area, ${count(rest.length)}`}
                        places={rest}
                    />
                </Rows>
            )}
            {!on ? null : !found && !nothing ? (
                <p role="status" className="px-4 text-[13px]">
                    Working out why…
                </p>
            ) : (
                nothing && (
                    <p className="px-4 text-[13px]">
                        No station is ruled out yet.
                    </p>
                )
            )}
            <Rows>
                <SwitchRow
                    title="Work out possible stations"
                    hint="Off can help an older phone"
                    checked={on}
                    onChange={(next) => displayHidingZones.set(next)}
                />
            </Rows>
        </>
    );
};
