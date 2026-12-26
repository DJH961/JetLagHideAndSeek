import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import {
    Check,
    Copy,
    Map as MapIcon,
    TriangleAlert,
    Undo2,
    X,
} from "lucide-react";
import type { ReactNode } from "react";

import { coveredHeight, TOP_INSET } from "@/components/map/view";
import { Button } from "@/components/ui/button";
import { panel, panelSize } from "@/lib/appearance";
import { defaultUnit, leafletMapContext, questions } from "@/lib/context";
import { formatDistance } from "@/lib/edition";
import { questionNumber } from "@/lib/questionStyle";
import {
    checkedFor,
    compareQuestions,
    copyQuestion,
    type DifferentPair,
    type Effect,
    withoutZoneChange,
    type ZoneCheck,
} from "@/lib/share/compare";
import {
    closeComparison,
    comparedMap,
    compareEffects,
    compareLayers,
    compareResult,
    type Layer,
    LAYERS,
    removeComparison,
    runComparison,
    shownPair,
    showPair,
    takenPairs,
    takeTheirs,
    toggleLayer,
    undoTake,
    zoneChecks,
} from "@/lib/share/compareSession";
import { answerText, questionTitle } from "@/lib/share/send";

import { Note, Problem, Rows, Section } from "./parts";
import { ShareMyMap } from "./ShareMyMap";

const percent = (share: number) => {
    if (share > 0 && share < 0.01) return "<1%";
    if (share < 1 && share > 0.99) return ">99%";
    return `${Math.round(share * 100)}%`;
};

const apart = (metres: number) =>
    formatDistance(
        defaultUnit.get() === "miles"
            ? { value: metres / 1609.344, unit: "miles" }
            : { value: metres, unit: "meters" },
    );

const pinsApart = ({ distance, ends }: DifferentPair) => {
    if (distance === undefined) return null;
    if (!ends) return `Pins ${apart(distance)} apart`;
    const parts = [
        ends.start >= 1 && `Start pins ${apart(ends.start)} apart`,
        ends.end >= 1 && `End pins ${apart(ends.end)} apart`,
    ].filter(Boolean);
    return parts.join(", ");
};

const km2 = (area: number) =>
    area < 50_000 ? "under 0.1 km²" : `${(area / 1e6).toFixed(1)} km²`;

/** A flip is never played down, however little area it moves today. */
const effectText = (effect: Effect, lead: string, flip: boolean) => {
    if (effect.size === "none") {
        return flip ? null : "No effect on the remaining area";
    }
    if (effect.size === "small" && !flip) return "Almost no effect";
    let before = percent(effect.before);
    let after = percent(effect.after);
    if (before === after) {
        before = `${(effect.before * 100).toFixed(1)}%`;
        after = `${(effect.after * 100).toFixed(1)}%`;
    }
    return [
        `${lead}: ${before} left becomes ${after}`,
        effect.removed && `${km2(effect.lost)} removed`,
        effect.added && `${km2(effect.gained)} added`,
    ]
        .filter(Boolean)
        .join(", ");
};

/** Both pins and everything that changes, in the part of the map in view. */
const showOnMap = (pair: DifferentPair) => {
    showPair(pair);
    panel.set("share");
    panelSize.set("half");
    const map = leafletMapContext.get();
    if (!map) return;
    const points = [pair.mine, pair.theirs].flatMap((question) => {
        const data = question.data as any;
        return question.id === "thermometer"
            ? [
                  [data.lngA, data.latA],
                  [data.lngB, data.latB],
              ]
            : [[data.lng, data.lat]];
    });
    const effect = compareEffects.get()[pair.mine.key];
    const areas =
        effect && effect !== "error" ? [effect.removed, effect.added] : [];
    const check = zoneChecks.get()[pair.mine.key]?.check;
    if (check?.status === "flip") {
        for (const { place } of [check.mine, check.theirs]) {
            if (place) points.push([place.lng, place.lat]);
        }
    }
    const [west, south, east, north] = turf.bbox(
        turf.featureCollection<any>([
            turf.multiPoint(points),
            ...areas.filter((area) => area !== null),
        ]),
    );
    map.fitBounds(
        [
            [south, west],
            [north, east],
        ],
        {
            paddingTopLeft: [32, TOP_INSET + 24],
            paddingBottomRight: [32, coveredHeight(map) + 24],
            maxZoom: 17,
        },
    );
};

/** The same patterns as the map draws, so the legend can be matched. */
const Swatch = ({ id }: { id: Layer }) => {
    const { color, dashed } = LAYERS.find((x) => x.id === id)!;
    return (
        <svg aria-hidden viewBox="0 0 24 24" className="size-6 shrink-0">
            <rect
                x="1"
                y="1"
                width="22"
                height="22"
                fill={color}
                fillOpacity="0.3"
                stroke={color}
                strokeWidth="2"
                strokeDasharray={dashed ? "4 3" : undefined}
            />
            {id === "both" && (
                <path d="M2 7h20M2 12h20M2 17h20" stroke={color} fill="none" />
            )}
            {id === "onlyMine" && (
                <path
                    d="M2 12L12 2M2 22L22 2M12 22L22 12"
                    stroke={color}
                    fill="none"
                />
            )}
            {id === "onlyTheirs" &&
                [7, 17].flatMap((x) =>
                    [7, 17].map((y) => (
                        <circle
                            key={`${x}-${y}`}
                            cx={x}
                            cy={y}
                            r="2"
                            fill={color}
                        />
                    )),
                )}
        </svg>
    );
};

const Row = ({
    heading,
    children,
}: {
    heading: string;
    children?: ReactNode;
}) => (
    <li className="flex flex-col gap-1 py-3 text-[13px] tabular-nums">
        <p className="text-[15px]">{heading}</p>
        {children}
    </li>
);

const Action = ({
    icon: Icon,
    label,
    onClick,
    pressed,
}: {
    icon: typeof Copy;
    label: string;
    onClick: () => void;
    pressed?: boolean;
}) => (
    <Button
        type="button"
        variant="outline"
        className="h-10"
        aria-pressed={pressed}
        onClick={onClick}
    >
        <Icon aria-hidden />
        {label}
    </Button>
);

/** The zone check of a pair; undefined while it is still being made. */
const useCheck = (pair: DifferentPair): ZoneCheck | undefined => {
    const entry = useStore(zoneChecks)[pair.mine.key];
    return entry?.for === checkedFor(pair) ? entry.check : undefined;
};

const Flip = ({ pair, check }: { pair: DifferentPair; check: ZoneCheck }) => {
    if (check.status !== "flip") return null;
    const unanswered =
        pair.mine.data.answered === false &&
        pair.theirs.data.answered === false;
    const sides = check.mine.members
        ? "with different places in reach"
        : "on both sides of the border";
    return (
        <>
            <p className="font-semibold">{check.change}</p>
            {pair.distance !== undefined && (
                <p>
                    {pinsApart(pair)}, {sides}.
                </p>
            )}
            {unanswered && (
                <p>
                    The hider&apos;s answer means something different on each
                    map. Agree on one pin.
                </p>
            )}
        </>
    );
};

const PairRow = ({ pair, number }: { pair: DifferentPair; number: number }) => {
    const effect = useStore(compareEffects)[pair.mine.key];
    const shown = useStore(shownPair)?.mine.key === pair.mine.key;
    const { mine, theirs, differs } = pair;
    const pinsOnly = differs.every((d) => d === "location");
    const settings = differs.includes("type") || differs.includes("settings");
    const check = useCheck(pair);
    const flip = check?.status === "flip";
    const effectLine =
        effect === undefined
            ? "Working out the effect…"
            : effect === "error"
              ? "Could not work out the effect."
              : effectText(
                    effect,
                    pinsOnly ? "With their pin" : "With theirs",
                    flip,
                );

    return (
        <Row heading={`${number}. ${questionTitle(mine)}`}>
            {settings && <p>Theirs: {questionTitle(theirs)}</p>}
            {(differs.includes("answer") || differs.includes("type")) && (
                <p className="font-semibold">
                    Mine: {answerText(mine)} · Theirs: {answerText(theirs)}
                </p>
            )}
            {flip ? (
                <Flip pair={pair} check={check} />
            ) : (
                pinsApart(pair) && <p>{pinsApart(pair)}</p>
            )}
            {check === undefined && <p>Checking for zone changes…</p>}
            {check?.status === "unchecked" && (
                <p className="font-semibold">
                    Could not check for zone changes
                </p>
            )}
            {check?.status === "same" && check.note && <p>{check.note}</p>}
            {check?.status === "same" && check.warning && (
                <p className="flex items-start gap-1.5 font-semibold">
                    <TriangleAlert
                        aria-hidden
                        className="mt-0.5 size-4 shrink-0"
                    />
                    {check.warning}
                </p>
            )}
            {effectLine && (
                <p className="text-muted-foreground">{effectLine}</p>
            )}
            <div className="mt-1 flex flex-wrap gap-2">
                {pair.distance !== undefined && !differs.includes("type") && (
                    <Action
                        icon={shown ? X : MapIcon}
                        label={shown ? "Back to comparison" : "Show on map"}
                        pressed={shown}
                        onClick={() =>
                            shown ? showPair(null) : showOnMap(pair)
                        }
                    />
                )}
                <Action
                    icon={Copy}
                    label={pinsOnly ? "Use their pin" : "Use theirs"}
                    onClick={() => takeTheirs([pair])}
                />
            </div>
        </Row>
    );
};

export const CompareView = () => {
    const theirs = useStore(comparedMap);
    const mine = useStore(questions);
    const layers = useStore(compareLayers);
    const result = useStore(compareResult);
    const effects = useStore(compareEffects);
    const taken = useStore(takenPairs);
    const checks = useStore(zoneChecks);
    if (!theirs) return null;

    const list = compareQuestions(mine, theirs.questions);
    const areas = result.status === "ready" ? result.areas : null;
    const number = (key: number) => questionNumber(mine, key);

    const pinsOnly = (pair: DifferentPair) =>
        pair.differs.every((d) => d === "location");
    const checkOf = (pair: DifferentPair) => {
        const entry = checks[pair.mine.key];
        return entry?.for === checkedFor(pair) ? entry.check : undefined;
    };
    const flips = list.different.filter(
        (pair) => checkOf(pair)?.status === "flip",
    );
    const others = list.different.filter((pair) => !flips.includes(pair));
    const checking = others.some((pair) => checkOf(pair) === undefined);
    const unchecked = others.filter(
        (pair) => checkOf(pair)?.status === "unchecked",
    ).length;
    const answers = others.filter((pair) => !pinsOnly(pair));
    const changed = (key: number) => {
        const effect = effects[key];
        return effect && effect !== "error" ? effect.lost + effect.gained : -1;
    };
    const pins = others
        .filter(pinsOnly)
        .sort((a, b) => changed(b.mine.key) - changed(a.mine.key));
    const safe = withoutZoneChange(pins, checks);
    const takeAll = safe.length > 1 || (safe.length === 1 && flips.length > 0);
    // Rows which only remain to be undone
    const undo = Object.values(taken).filter(
        (pair) =>
            mine.some((q) => q.key === pair.mine.key) &&
            !list.different.some((x) => x.mine.key === pair.mine.key),
    );

    const count = (n: number, one: string, many: string) =>
        n > 0 && `${n} ${n === 1 ? one : many}`;
    const missing = list.onlyMine.length + list.onlyTheirs.length;
    const answerCount = answers.filter(
        (pair) =>
            pair.differs.includes("answer") || pair.differs.includes("type"),
    ).length;
    const found = [
        count(answerCount, "answer differs", "answers differ"),
        count(
            answers.length - answerCount,
            "question is set differently",
            "questions are set differently",
        ),
        count(pins.length, "pin differs", "pins differ"),
        count(missing, "question is missing", "questions are missing"),
    ].filter(Boolean);
    const verdict = [
        flips.length > 0 &&
            `Check first: ${flips.length} ${flips.length === 1 ? "pin changes" : "pins change"} the zone.`,
        checking && "Checking for zone changes…",
        unchecked > 0 &&
            `Could not check ${unchecked} ${unchecked === 1 ? "pin" : "pins"} for zone changes.`,
        !found.length
            ? flips.length
                ? "Same questions."
                : "Same questions on both maps."
            : `${missing ? "" : "Same questions, "}${found.join(", ")}.`,
        areas &&
            (areas.mine || areas.theirs
                ? `${percent(areas.share.both)} of the remaining area is the same.`
                : "Nothing is left on either map."),
    ]
        .filter(Boolean)
        .join(" ");

    return (
        <>
            <Section title="Comparison">
                <p role="status" className="text-[15px] font-semibold">
                    {verdict}
                </p>
                {result.status === "loading" && (
                    <Note>Working out both areas…</Note>
                )}
                {result.status === "error" && (
                    <>
                        <Problem>
                            Could not work out the areas. Check your connection
                            and try again.
                        </Problem>
                        <Button
                            type="button"
                            variant="outline"
                            className="h-11"
                            onClick={runComparison}
                        >
                            Try again
                        </Button>
                    </>
                )}
                {areas?.gameAreaDiffers && (
                    <Note>The two maps have different game areas.</Note>
                )}
                {areas?.approximate && (
                    <Note>
                        Their area is approximate: matching and measuring
                        questions may use places from your game area.
                    </Note>
                )}
                <Button
                    type="button"
                    variant="outline"
                    className="h-11"
                    onClick={closeComparison}
                >
                    <X aria-hidden />
                    Close comparison
                </Button>
            </Section>

            {flips.length > 0 && (
                <Section
                    title={
                        <>
                            <TriangleAlert
                                aria-hidden
                                className="size-5 shrink-0"
                            />
                            Zone changes
                        </>
                    }
                >
                    <Rows>
                        {flips.map((pair) => (
                            <PairRow
                                key={pair.mine.key}
                                pair={pair}
                                number={number(pair.mine.key)}
                            />
                        ))}
                    </Rows>
                </Section>
            )}

            {answers.length > 0 && (
                <Section title="Different answers">
                    <Rows>
                        {answers.map((pair) => (
                            <PairRow
                                key={pair.mine.key}
                                pair={pair}
                                number={number(pair.mine.key)}
                            />
                        ))}
                    </Rows>
                </Section>
            )}

            {pins.length + undo.length > 0 && (
                <Section title="Pins differ">
                    {flips.length > 0 && (
                        <Note>
                            {flips.length === 1
                                ? "1 zone change"
                                : `${flips.length} zone changes`}{" "}
                            left to decide, above.
                        </Note>
                    )}
                    {takeAll && (
                        <Button
                            type="button"
                            variant="outline"
                            className="h-11"
                            onClick={() => takeTheirs(safe)}
                        >
                            <Copy aria-hidden />
                            Use all their pins
                        </Button>
                    )}
                    <Rows>
                        {pins.map((pair) => (
                            <PairRow
                                key={pair.mine.key}
                                pair={pair}
                                number={number(pair.mine.key)}
                            />
                        ))}
                        {undo.map((pair) => (
                            <Row
                                key={pair.mine.key}
                                heading={`${number(pair.mine.key)}. ${questionTitle(pair.theirs)}`}
                            >
                                <p>Now using theirs.</p>
                                <div className="mt-1">
                                    <Action
                                        icon={Undo2}
                                        label="Undo"
                                        onClick={() => undoTake(pair.mine.key)}
                                    />
                                </div>
                            </Row>
                        ))}
                    </Rows>
                </Section>
            )}

            {list.onlyTheirs.length > 0 && (
                <Section title="Missing on my side">
                    <Rows>
                        {list.onlyTheirs.map((q) => (
                            <Row
                                key={q.key}
                                heading={`${questionTitle(q)}: ${answerText(q)}`}
                            >
                                <div className="mt-1">
                                    <Action
                                        icon={Copy}
                                        label="Copy to my map"
                                        onClick={() => copyQuestion(q)}
                                    />
                                </div>
                            </Row>
                        ))}
                    </Rows>
                </Section>
            )}

            {list.onlyMine.length > 0 && (
                <Section title="Missing on theirs">
                    <Rows>
                        {list.onlyMine.map((q) => (
                            <Row
                                key={q.key}
                                heading={`${number(q.key)}. ${questionTitle(q)}: ${answerText(q)}`}
                            />
                        ))}
                    </Rows>
                </Section>
            )}

            <Note>{list.same.length} the same</Note>

            {areas && (
                <Section title="On the map">
                    <ul className="flex flex-col">
                        {LAYERS.map(({ id, label }) => (
                            <li key={id}>
                                <button
                                    type="button"
                                    aria-pressed={layers[id]}
                                    onClick={() => toggleLayer(id)}
                                    className="flex min-h-11 w-full items-center gap-3 rounded-md text-left text-[15px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                    <Swatch id={id} />
                                    <span className="flex-1">{label}</span>
                                    <span className="tabular-nums">
                                        {percent(areas.share[id])}
                                    </span>
                                    <span className="flex w-16 items-center gap-1 text-[13px] text-muted-foreground">
                                        {layers[id] && (
                                            <Check
                                                aria-hidden
                                                className="size-4"
                                            />
                                        )}
                                        {layers[id] ? "Shown" : "Hidden"}
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                    <Note>
                        Of the game area, mine has{" "}
                        {percent(areas.remaining.mine)} left, theirs{" "}
                        {percent(areas.remaining.theirs)}.
                    </Note>
                </Section>
            )}

            <Section title="Share back">
                <ShareMyMap label="Send them my map" />
                <Button
                    type="button"
                    variant="ghost"
                    className="h-11"
                    onClick={removeComparison}
                >
                    Remove their map
                </Button>
            </Section>
        </>
    );
};
