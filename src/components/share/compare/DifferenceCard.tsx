import { useStore } from "@nanostores/react";
import { useState } from "react";

import { Plus, TriangleAlert, Undo2 } from "@/components/icons";
import { PatternFill } from "@/components/PatternFill";
import { Button } from "@/components/ui/button";
import { colorblindMode } from "@/lib/appearance";
import { defaultUnit, questions } from "@/lib/context";
import { type PinColor, pinStyle, questionNumber } from "@/lib/questionStyle";
import { reachDifference, type ZoneCheck } from "@/lib/share/compare";
import {
    addTheirs,
    type Decision,
    keepMine,
    shownPair,
    showPair,
    takeTheirs,
    undoDecision,
} from "@/lib/share/compareSession";
import { answerText, questionTitle } from "@/lib/share/send";
import type { MapArea } from "@/maps/engine";
import type { Question } from "@/maps/schema";

import { MiniMaps } from "./MiniMaps";
import type { Card } from "./model";
import { showOnMap } from "./showOnMap";
import { details, isUnanswered, sentence, theirAnswer } from "./words";

/** The question's number in its pin colour, as on its card. */
const Disc = ({ question }: { question: Question }) => {
    const colorblind = useStore(colorblindMode);
    const number = questionNumber(useStore(questions), question.key);
    const data = question.data as any;
    const style = pinStyle((data.color ?? data.colorA) as PinColor, colorblind);
    return (
        <span
            className="relative inline-flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-input"
            style={{ backgroundColor: style.fill }}
        >
            <PatternFill
                pattern={style.pattern}
                ink={style.ink}
                opacity={0.8}
            />
            <span className="relative inline-flex size-6 items-center justify-center rounded-full bg-white text-[13px] font-semibold tabular-nums text-black">
                {number || <Plus aria-label="New" className="size-4" />}
            </span>
        </span>
    );
};

const Heading = ({ question }: { question: Question }) => (
    <h3 className="flex items-center gap-2 text-[15px] font-semibold">
        <Disc question={question} />
        <span className="min-w-0 break-words">{questionTitle(question)}</span>
    </h3>
);

/** What each picture is about. */
const captions = (card: Card): (string | null)[] => {
    const check: ZoneCheck | undefined = card.check;
    if (check?.status === "flip") {
        if (!check.mine.members) return [check.mine.name, check.theirs.name];
        const only = reachDifference(check.mine, check.theirs);
        return [only.mine, only.theirs].map((places) =>
            places.length
                ? `Also ${places.map((x) => x.name).join(", ")}`
                : "Nothing extra",
        );
    }
    return [card.mine, card.theirs].map((question) =>
        question && question.data.answered !== false
            ? answerText(question)
            : null,
    );
};

/** One line for a choice already made. */
export const Chosen = ({
    id,
    question,
    decision,
}: {
    id: string;
    question: Question;
    decision: Decision;
}) => (
    <li className="flex items-center gap-2 py-2">
        <Disc question={question} />
        <span className="min-w-0 flex-1 break-words text-[13px]">
            {decision.kind === "kept"
                ? "Kept yours"
                : decision.kind === "added"
                  ? "Added"
                  : "Using theirs"}
            : {questionTitle(question)}
        </span>
        <Button
            type="button"
            variant="ghost"
            className="h-11 shrink-0"
            onClick={() => undoDecision(id)}
        >
            <Undo2 aria-hidden />
            Undo
        </Button>
    </li>
);

export const DifferenceCard = ({
    card,
    mapData,
}: {
    card: Card;
    mapData: MapArea | null;
}) => {
    const unit = useStore(defaultUnit);
    const shown = useStore(shownPair);
    const [open, setOpen] = useState(false);
    const { kind, pair, mine, theirs, id, sig, rank } = card;
    const question = (mine ?? theirs)!;
    const onMap = !!pair && shown?.mine.key === pair.mine.key;
    const mappable =
        !!pair && pair.distance !== undefined && !pair.differs.includes("type");
    const captioned = captions(card);
    const numbers = details(card, unit);
    const pictures = (
        <MiniMaps
            mine={mine}
            theirs={theirs}
            mapData={mapData}
            captions={captioned}
        />
    );
    const warn =
        kind === "flip" ||
        (card.check?.status === "same" && !!card.check.warning) ||
        card.check?.status === "unchecked";

    const choice = (label: string, run: () => void) => (
        <Button
            type="button"
            variant="outline"
            className="h-11 flex-1"
            onClick={run}
        >
            {label}
        </Button>
    );

    return (
        <li className="flex flex-col gap-2 py-4">
            <Heading question={question} />
            <p className="flex items-start gap-1.5 text-[15px]">
                {warn && (
                    <TriangleAlert
                        aria-label="Warning"
                        className="mt-1 size-4 shrink-0"
                    />
                )}
                <span className="min-w-0">{sentence(card, unit)}</span>
            </p>
            {kind === "flip" && pair!.differs.includes("answer") && (
                <p className="text-[15px]">
                    {theirAnswer(answerText(mine!), answerText(theirs!))}
                </p>
            )}
            {kind === "flip" && isUnanswered(pair!) && (
                <p className="text-[15px] font-semibold">
                    Agree on one pin first.
                </p>
            )}
            {mappable ? (
                <button
                    type="button"
                    aria-pressed={onMap}
                    aria-label={`Yours: ${captioned[0] ?? "your pin"}. Theirs: ${captioned[1] ?? "their pin"}. ${onMap ? "Back to the comparison" : "Show on the big map"}.`}
                    onClick={() => (onMap ? showPair(null) : showOnMap(pair))}
                    className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:ring-2 aria-pressed:ring-foreground"
                >
                    {pictures}
                </button>
            ) : (
                <div>{pictures}</div>
            )}
            {mappable && (
                <p className="text-[13px] text-muted-foreground">
                    {onMap
                        ? "On the big map. Tap again to go back."
                        : "Tap to see it on the big map."}
                </p>
            )}
            <div className="flex gap-2">
                {kind === "theirs" ? (
                    <>
                        {choice("Add it", () => addTheirs(theirs!, rank))}
                        {choice("Skip", () => keepMine(id, sig, rank))}
                    </>
                ) : kind === "mine" ? (
                    choice("Keep mine", () => keepMine(id, sig, rank))
                ) : (
                    <>
                        {choice("Keep mine", () => keepMine(id, sig, rank))}
                        {choice("Use theirs", () => takeTheirs([pair!], rank))}
                    </>
                )}
            </div>
            {numbers.length > 0 && (
                <>
                    <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setOpen(!open)}
                        className="min-h-11 self-start rounded-md text-[13px] text-muted-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        Details
                    </button>
                    {open &&
                        numbers.map((line) => (
                            <p
                                key={line}
                                className="text-[13px] tabular-nums text-muted-foreground"
                            >
                                {line}
                            </p>
                        ))}
                </>
            )}
        </li>
    );
};
