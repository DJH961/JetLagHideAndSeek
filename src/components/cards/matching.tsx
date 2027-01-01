import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import * as React from "react";

import CustomInitDialog from "@/components/CustomInitDialog";
import { noticeToast } from "@/components/game/NoticeToast";
import { Pencil } from "@/components/icons";
import { LatitudeLongitude } from "@/components/LatLngPicker";
import { lineReach } from "@/components/map/lineOverlay";
import { divisionOf, PlaceIcon, type PlaceValue } from "@/components/PlaceIcon";
import { defaultZoneLevel } from "@/lib/areas";
import {
    customInitPreference,
    triggerLocalRefresh,
    updateQuestionData,
} from "@/lib/context";
import { levelsInPlay, startLevel } from "@/lib/game/catalog";
import { houseRules, sizeNow } from "@/lib/game/ledger";
import {
    degreeStep,
    isEnding,
    kindFields,
    lengthStart,
    regionalById,
    valueOf,
} from "@/lib/game/rules";
import { hasPin } from "@/maps/customZones";
import { isLineQuestion, lineFor, lineText } from "@/maps/lines";
import {
    degreeBand,
    determineMatchingBoundary,
    findMatchingPlaces,
} from "@/maps/questions/matching";
import type { MatchingQuestion } from "@/maps/schema";

import { answerText } from "./answerLabels";
import { Answers } from "./Answers";
import { QuestionCard } from "./base";
import {
    askedLine,
    findCategory,
    inSentence,
    rememberCategory,
} from "./categories";
import { CategoryGrid } from "./CategoryGrid";
import { CustomControls, ZoneLevel } from "./CustomControls";
import { Held } from "./Held";
import { LineChoice, LineWord } from "./LineChoice";
import { PinText } from "./PinText";
import { cancelPrefill, PrefillStatus, runPrefill } from "./prefill";
import { ReferenceLine } from "./ReferenceLine";
import { StationChoice } from "./StationChoice";

/** Compared with the station nearest to the pin. */
const FROM_STATION = new Set<string>([
    "same-first-letter-station",
    "same-length-station",
    "same-train-line",
]);

const referenceLabel = (data: MatchingQuestion) => {
    if (isEnding({ id: "matching", data })) return "Seekers' station";
    switch (data.type) {
        case "zone":
        case "letter-zone":
        case "custom-zone":
            return "Seekers' zone";
        case "same-first-letter-station":
        case "same-length-station":
        case "same-train-line":
            return "Seekers' station";
        case "landmass":
            return "Seekers' landmass";
        case "custom-points":
            return "Seekers' nearest point";
        case "elevation":
            return "Seekers' height";
        case "ecoregion":
            return "Seekers' ecoregion";
        default:
            return `Seekers' nearest ${findCategory(
                "matching",
                data.type,
            ).name.toLowerCase()}`;
        case "local":
            return `Seekers' nearest ${inSentence(
                findCategory("matching", valueOf(data)).name,
            )}`;
    }
};

/** "49.6° north", the digits which have to be the same. */
const Degree = ({ data }: { data: MatchingQuestion }) => {
    const lat = data.type === "degree-lat";
    const [west, south, east, north] = turf.bbox(
        degreeBand(lat ? "lat" : "lng", data, (data as { step?: number }).step),
    );
    const ends = lat ? [south, north] : [west, east];
    const side = (lat ? data.lat : data.lng) < 0;
    const [from, to] = ends.map(Math.abs).sort((a, b) => a - b);
    const word = lat ? (side ? "south" : "north") : side ? "west" : "east";
    return (
        <p className="text-[15px]">
            Same: from <b>{from}°</b> to just below <b>{to}°</b> {word}. No
            rounding. <PinText at={data} />
        </p>
    );
};

/** The list which counts, as nobody could guess it. */
const Endings = ({ list }: { list: string[] }) => (
    <p className="text-[13px]">
        The longest of these counts: {list.map((x) => `-${x}`).join(", ")}.
        Names with none of them count as the same.
    </p>
);

export const MatchingQuestionComponent = ({
    data,
    questionKey,
    sub,
    className,
}: {
    data: MatchingQuestion;
    questionKey: number;
    sub?: string;
    className?: string;
}) => {
    useStore(triggerLocalRefresh);
    const $customInitPref = useStore(customInitPreference);
    const [pendingCustomType, setPendingCustomType] = React.useState<
        "custom-zone" | "custom-points" | null
    >(null);
    const update = (patch: Record<string, unknown>) =>
        updateQuestionData(questionKey, patch);
    const question = { id: "matching", key: questionKey, data } as const;
    const line = (data as { line?: string }).line;
    const ending =
        isEnding(question) && data.type === "local" ? data.local : undefined;
    const reach = useStore(lineReach);
    const rules = useStore(houseRules);

    const startCustom = (
        type: "custom-zone" | "custom-points",
        prefill: boolean,
    ) => {
        const source: any = data;
        // The category should be defined such that no error is thrown if this is a zone question.
        const cat = source.cat ?? {
            adminLevel: defaultZoneLevel(data.lat, data.lng, 3),
        };
        const blank = () => {
            noticeToast(
                Pencil,
                type === "custom-zone" ? "Draw the zone" : "Draw the points",
                { detail: "on the map" },
            );
            return type === "custom-zone" ? undefined : [];
        };

        if (!prefill) {
            cancelPrefill(questionKey);
            update({ type, cat, local: undefined, geo: blank() });
            return;
        }

        runPrefill(questionKey, async () => {
            if (type === "custom-zone") {
                const boundary = await determineMatchingBoundary(source);
                return {
                    type,
                    cat,
                    local: undefined,
                    geo: boundary || undefined,
                };
            }

            const places =
                source.type === "airport" ||
                source.type === "major-city" ||
                (source.type === "local" &&
                    !isEnding({ id: "matching", data: source })) ||
                source.type.endsWith("-full")
                    ? await findMatchingPlaces(source)
                    : blank();
            return { type, cat, local: undefined, geo: places };
        });
    };

    const setCategory = (value: string) => {
        rememberCategory("matching", value);
        if (value === valueOf(data)) return;
        if (value === "custom-zone" || value === "custom-points") {
            if ($customInitPref === "ask") {
                setPendingCustomType(value);
                return;
            }
            startCustom(value, $customInitPref === "prefill");
            return;
        }

        cancelPrefill(questionKey);
        update({
            local: undefined,
            ...kindFields("matching", value),
            // Zone questions need a level; on others it would change which
            // question of the book this counts as
            cat:
                value === "zone" || value === "letter-zone"
                    ? ((data as any).cat ?? {
                          adminLevel: startLevel("matching", value, data, 3),
                      })
                    : undefined,
            line: lineFor(value, line),
            step: undefined,
            ...degreeStep(value, sizeNow.get()),
            lengthComparison: undefined,
            ...lengthStart(value, houseRules.get()),
            ...(value === "same-length-station" && { same: true }),
        });
    };

    return (
        <QuestionCard
            questionKey={questionKey}
            type="matching"
            pickers={[
                {
                    control: "category",
                    icon: (
                        <PlaceIcon
                            value={valueOf(data) as PlaceValue}
                            division={divisionOf(
                                data,
                                (data as any).cat?.adminLevel,
                            )}
                        />
                    ),
                    label: askedLine("matching", data) ?? "",
                    content: (close) => (
                        <CategoryGrid
                            kind="matching"
                            at={data}
                            value={valueOf(data)}
                            onPick={(value) => {
                                close();
                                setCategory(value);
                            }}
                        />
                    ),
                },
                ...(isLineQuestion(question) && line
                    ? [
                          {
                              control: "line",
                              label: lineText(data),
                              extra: data.type === "same-line" && (
                                  <LineWord id={line} />
                              ),
                              content: (close: () => void) => (
                                  <LineChoice
                                      type={data.type}
                                      at={data}
                                      onPick={(line) => {
                                          close();
                                          update({ line });
                                      }}
                                  />
                              ),
                          },
                      ]
                    : []),
            ]}
            answer={answerText(question)}
            sub={sub}
            className={className}
            locked={!data.drag}
            setLocked={(locked) => update({ drag: !locked })}
            hidden={data.hidden}
            setHidden={(hidden) => update({ hidden })}
            location={
                hasPin(question) && (
                    <LatitudeLongitude
                        latitude={data.lat}
                        longitude={data.lng}
                        onChange={(lat, lng) =>
                            update({
                                ...(lat !== null && { lat }),
                                ...(lng !== null && { lng }),
                            })
                        }
                        disabled={!data.drag || data.pinLocked}
                    />
                )
            }
        >
            <CustomInitDialog
                open={pendingCustomType !== null}
                onOpenChange={(open) => {
                    if (!open) setPendingCustomType(null);
                }}
                onBlank={() => {
                    if (!pendingCustomType) return;
                    setPendingCustomType(null);
                    startCustom(pendingCustomType, false);
                }}
                onPrefill={() => {
                    if (!pendingCustomType) return;
                    setPendingCustomType(null);
                    startCustom(pendingCustomType, true);
                }}
            />
            <PrefillStatus questionKey={questionKey} />
            {(data.type === "zone" || data.type === "letter-zone") && (
                <Held questionKey={questionKey} control="level">
                    <ZoneLevel
                        at={data}
                        allowed={levelsInPlay(
                            "matching",
                            data.type,
                            data,
                            rules,
                        )}
                        level={data.cat.adminLevel}
                        onChange={(adminLevel) =>
                            update({ cat: { ...data.cat, adminLevel } })
                        }
                        disabled={!data.drag}
                    />
                </Held>
            )}
            {!isLineQuestion(question) ? (
                <>
                    {data.type === "degree-lat" ||
                    data.type === "degree-lng" ? (
                        <Degree data={data} />
                    ) : (
                        <ReferenceLine
                            question={question}
                            label={referenceLabel(data)}
                        />
                    )}
                    {ending && (
                        <Endings
                            list={regionalById(ending)?.question.endings ?? []}
                        />
                    )}
                    {data.drag &&
                        !data.pinLocked &&
                        (FROM_STATION.has(data.type) || ending) && (
                            <Held questionKey={questionKey} control="pin">
                                <StationChoice
                                    type={data.type}
                                    at={data}
                                    onPick={update}
                                />
                            </Held>
                        )}
                </>
            ) : line ? (
                <p className="text-[13px]">
                    {reach?.key === questionKey &&
                        `Reaches ${reach.reached} of the ${reach.total} stations still possible. `}
                    <span className="text-muted-foreground">
                        Counts even if the hiders took something else.
                    </span>{" "}
                    <PinText at={data} />
                </p>
            ) : (
                <div className="flex flex-col gap-2">
                    <h3 className="text-[17px] font-semibold">
                        {data.type === "same-mode"
                            ? "What are you traveling with?"
                            : "Which line are you on?"}
                    </h3>
                    <Held questionKey={questionKey} control="line">
                        <LineChoice
                            type={data.type}
                            at={data}
                            onPick={(line) => update({ line })}
                        />
                    </Held>
                </div>
            )}
            {(data.type === "custom-zone" || data.type === "custom-points") &&
                data.drag && (
                    <Held questionKey={questionKey} control="places">
                        <CustomControls
                            questionKey={questionKey}
                            data={data}
                            presetTypeHint={data.type}
                        />
                    </Held>
                )}
            {(!isLineQuestion(question) || line) && (
                <Answers question={question} disabled={!data.drag} />
            )}
            {data.type === "same-train-line" && (
                <p className="text-xs text-muted-foreground">
                    Train line data may miss stations.
                </p>
            )}
        </QuestionCard>
    );
};
