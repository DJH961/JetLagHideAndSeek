import { useStore } from "@nanostores/react";
import { Check, Copy, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { questions } from "@/lib/context";
import {
    compareQuestions,
    copyQuestion,
    type Difference,
} from "@/lib/share/compare";
import {
    closeComparison,
    comparedMap,
    compareLayers,
    compareResult,
    type Layer,
    LAYERS,
    removeComparison,
    runComparison,
    toggleLayer,
} from "@/lib/share/compareSession";
import { answerText, questionTitle } from "@/lib/share/send";
import type { Question } from "@/maps/schema";

import { Note, Problem, Section } from "./parts";
import { ShareMyMap } from "./ShareMyMap";

const percent = (share: number) =>
    share > 0 && share < 0.01 ? "<1%" : `${Math.round(share * 100)}%`;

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

const where = (question: Question) => {
    const data = question.data as any;
    const at = (lat: number, lng: number) =>
        `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    return question.id === "thermometer"
        ? `${at(data.latA, data.lngA)} to ${at(data.latB, data.lngB)}`
        : at(data.lat, data.lng);
};

const describe = (question: Question, differs: Difference[]) =>
    differs
        .map((difference) => {
            if (difference === "answer") return answerText(question);
            if (difference === "location") return where(question);
            return questionTitle(question);
        })
        .join(" · ");

const CopyButton = ({ question }: { question: Question }) => (
    <Button
        type="button"
        variant="outline"
        className="h-10 self-start"
        onClick={() => copyQuestion(question)}
    >
        <Copy aria-hidden />
        Copy to my map
    </Button>
);

export const CompareView = () => {
    const theirs = useStore(comparedMap);
    const mine = useStore(questions);
    const layers = useStore(compareLayers);
    const result = useStore(compareResult);
    if (!theirs) return null;

    const list = compareQuestions(mine, theirs.questions);
    const areas = result.status === "ready" ? result.areas : null;
    const identical =
        !list.onlyMine.length &&
        !list.onlyTheirs.length &&
        !list.different.length;

    return (
        <>
            <Section title="Comparison">
                <Button
                    type="button"
                    variant="outline"
                    className="h-11"
                    onClick={closeComparison}
                >
                    <X aria-hidden />
                    Close comparison
                </Button>
                {result.status === "loading" && (
                    <p role="status" className="text-[15px]">
                        Working out both areas…
                    </p>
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
                {areas && (
                    <>
                        <ul className="flex flex-col gap-1">
                            {LAYERS.map(({ id, label }) => (
                                <li key={id}>
                                    <button
                                        type="button"
                                        aria-pressed={layers[id]}
                                        onClick={() => toggleLayer(id)}
                                        className="flex min-h-11 w-full items-center gap-3 rounded-md border border-border px-3 text-left text-[15px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                            Shares of everything left on either map. Of the game
                            area, mine has {percent(areas.remaining.mine)} left,
                            theirs {percent(areas.remaining.theirs)}.
                        </Note>
                        {areas.gameAreaDiffers && (
                            <Note>The two maps have different game areas.</Note>
                        )}
                        {areas.approximate && (
                            <Note>
                                Their area is approximate: matching and
                                measuring questions may use places from your
                                game area.
                            </Note>
                        )}
                    </>
                )}
            </Section>

            <Section title="Questions">
                <p className="text-[15px] tabular-nums">
                    {list.same.length} the same on both maps.
                    {identical && " There are no differences."}
                </p>
                {list.onlyTheirs.length > 0 && (
                    <>
                        <h3 className="text-[15px] font-semibold">
                            Missing on my side
                        </h3>
                        {list.onlyTheirs.map((q) => (
                            <div key={q.key} className="flex flex-col gap-1">
                                <p className="text-[15px]">
                                    {questionTitle(q)}: {answerText(q)}
                                </p>
                                <CopyButton question={q} />
                            </div>
                        ))}
                    </>
                )}
                {list.onlyMine.length > 0 && (
                    <>
                        <h3 className="text-[15px] font-semibold">
                            Missing on theirs
                        </h3>
                        {list.onlyMine.map((q) => (
                            <p key={q.key} className="text-[15px]">
                                {questionTitle(q)}: {answerText(q)}
                            </p>
                        ))}
                    </>
                )}
                {list.different.length > 0 && (
                    <>
                        <h3 className="text-[15px] font-semibold">Different</h3>
                        {list.different.map(({ mine, theirs, differs }) => (
                            <div key={mine.key} className="flex flex-col gap-1">
                                <p className="text-[15px]">
                                    {questionTitle(mine)}
                                </p>
                                <p className="text-[13px] tabular-nums">
                                    Mine: {describe(mine, differs)}
                                    <br />
                                    Theirs: {describe(theirs, differs)}
                                </p>
                                <CopyButton question={theirs} />
                            </div>
                        ))}
                    </>
                )}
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
